import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { launches, launchScores, prospects, tasks, type Launch, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { createWorkspace, upsertConnection } from "../store";
import { LAUNCH_CHECKS, type LaunchCheckId, type ProductBrief } from "../types";
import { latestScores, launchFacts, LaunchScoreError, listLaunchScores, scoreBlocked, scoreLaunch } from "./launch-score";
import { fixFirst, LAUNCH_CHECK_INFO, scoreWord } from "./launch-score-info";

const NOW = new Date("2026-12-29T09:00:00Z");
const scores: Record<LaunchCheckId, number> = { need: 7, audience: 5, offer: 6, proof: 1, reach: 2, channels: 6, goal: 3, ready: 9 };

let db: Db;
let ws: Workspace;
let launch: Launch;

const asked: Array<{ prompt: string; system: string; feature: string }> = [];
const answer = (over: Partial<Record<LaunchCheckId, number>> = {}) =>
  (async (opts: { prompt: string; system: string; feature: string }) => {
    asked.push(opts);
    const all = { ...scores, ...over };
    return {
      verdict: " Unlikely as it stands, because almost nobody hears about it. ",
      biggestRisk: "Nobody to tell on the day.",
      ...Object.fromEntries(LAUNCH_CHECKS.map((id) => [id, { score: all[id], why: `Why ${id}.`, fix: `Fix ${id}.` }])),
    };
  }) as never;

async function addLaunch(over: Partial<Launch> = {}): Promise<Launch> {
  const id = newId("lch");
  await db.insert(launches).values({
    id,
    workspaceId: ws.id,
    name: "Fylla",
    type: "product",
    product: "Turns any PDF into a smart form",
    audience: "Accountants",
    goal: "200 signups",
    link: "https://fylla.example",
    launchDate: "2027-01-12",
    channels: ["gmail", "x", "resend"],
    contacts: [{ name: "Dana", email: "dana@example.com" }],
    checklist: [
      { id: "a", label: "Pricing page", done: true },
      { id: "b", label: "Demo", done: false },
    ],
    plannedBy: "claude",
    createdAt: NOW,
    ...over,
  });
  return (await db.select().from(launches).where(eq(launches.id, id)))[0]!;
}
const step = (launchId: string, channel: "x" | "gmail", title: string, status: "planned" | "skipped" = "planned") =>
  db.insert(tasks).values({ id: newId("tsk"), launchId, offsetDays: 0, dueDate: "2027-01-12", dueTime: "09:00", channel, kind: "post", title, brief: "", status, createdAt: NOW });

beforeAll(async () => {
  db = await getDb();
  ws = await createWorkspace(db, { name: "Acme", timezone: "UTC" });
  launch = await addLaunch();
  await step(launch.id, "x", "Launch thread");
  await step(launch.id, "x", "Behind the scenes");
  await step(launch.id, "gmail", "Tell early users");
  await step(launch.id, "x", "Removed step", "skipped");
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "gmail", secrets: {}, connected: true });
  const person = { workspaceId: ws.id, launchId: launch.id, research: { fit: "some", fitReason: "", hook: "", whyNow: "", source: "" } as const, createdAt: NOW, updatedAt: NOW };
  await db.insert(prospects).values([
    { ...person, id: "prs_1", name: "A", stage: "replied", sentAt: NOW, repliedAt: NOW },
    { ...person, id: "prs_2", name: "B", stage: "sent", sentAt: NOW },
    { ...person, id: "prs_3", name: "C", stage: "draft" },
  ]);
});

describe("when a launch can be scored", () => {
  it("is before it starts, up to and on launch day", () => {
    const base = { type: "product", status: "active", launchDate: "2026-12-29", plannedBy: "claude" } as const;
    expect(scoreBlocked(base, 5, "2026-12-29")).toBeNull();
    expect(scoreBlocked(base, 5, "2026-12-30")).toContain("Launch day has passed");
    expect(scoreBlocked({ ...base, type: "growth" }, 5, "2027-01-05")).toBeNull();
    expect(scoreBlocked({ ...base, status: "done" }, 5, "2026-12-29")).toBe("This launch is archived.");
    expect(scoreBlocked({ ...base, plannedBy: null }, 0, "2026-12-29")).toBe("Claude scores it once the plan is written.");
  });
});

describe("what Claude is told", () => {
  it("is counted, and leaves out removed steps", async () => {
    const plan = await db.select().from(tasks).where(eq(tasks.launchId, launch.id));
    const facts = await launchFacts(db, ws, launch, plan, "2026-12-29");
    expect(facts).toEqual([
      "14 days until launch day",
      "3 steps in the plan: X 2, Gmail 1",
      "1 person on this launch's outreach list",
      "3 people saved in Sales for it, 2 written to, 1 replied",
      "Connected: Gmail",
      "Posted by hand: X",
      "Not connected yet: Resend",
      "1 of 2 things on the checklist done",
      "No prep kit yet",
      "Link: https://fylla.example",
      "Claude has not read the product page",
    ]);
  });

  it("says plainly when there is nothing", async () => {
    const bare = await addLaunch({ type: "growth", launchDate: "2026-12-29", contacts: [], checklist: [], link: "", channels: [] });
    expect(await launchFacts(db, ws, bare, [], "2026-12-29")).toEqual([
      "Runs from Tue, Dec 29 to Mon, Jan 25",
      "No steps in the plan",
      "Nobody on this launch's outreach list",
      "Nobody saved in Sales for it",
      "No tools connected",
      "No prep kit yet",
      "No link to send people to",
    ]);
  });
});

describe("scoring a launch", () => {
  it("averages the checks, keeps the facts and notes, and saves it", async () => {
    const row = await scoreLaunch(db, ws, launch, "  300 emails  ", { ask: answer(), now: NOW });
    // 7+5+6+1+2+6+3+9 = 39 of 80.
    expect(row.report.score).toBe(49);
    expect(row.report.verdict).toBe("Unlikely as it stands, because almost nobody hears about it.");
    expect(row.report.checks.map((c) => c.id)).toEqual([...LAUNCH_CHECKS]);
    expect(row.report.notes).toBe("300 emails");
    expect(row.report.facts).toContain("14 days until launch day");

    const { prompt, system, feature } = asked.at(-1)!;
    expect(feature).toBe("launch_score");
    expect(prompt).toContain("Goal: 200 signups");
    expect(prompt).toContain("<notes>\n300 emails\n</notes>");
    expect(prompt).toContain("- 3 people saved in Sales for it, 2 written to, 1 replied");
    expect(prompt).toContain("X: Launch thread");
    expect(prompt).not.toContain("Removed step");
    expect(prompt).not.toContain("dana@example.com");
    expect(system).toContain("Never write a percentage or odds");
    expect((await listLaunchScores(db, launch.id))[0]?.id).toBe(row.id);
  });

  it("tells Claude when the founder left out what they have, and what the page leaves unclear", async () => {
    const brief = { by: "claude", url: "https://fylla.example", readAt: "", pageTitle: "", summary: "Forms that fill themselves.", whatItDoes: "", whoItsFor: "", features: [], pricing: "$9 a month", callToAction: "", gaps: ["What stays free"] } as ProductBrief;
    await scoreLaunch(db, ws, { ...launch, productBrief: brief }, "", { ask: answer(), now: new Date(NOW.getTime() + 60_000) });
    const { prompt } = asked.at(-1)!;
    expect(prompt).toContain("The founder did not say what followers");
    expect(prompt).not.toContain("<notes>");
    expect(prompt).toContain("Pricing on the page: $9 a month");
    expect(prompt).toContain("Unclear on the product page: What stays free");
  });

  it("keeps scores between 0 and 10, and lists the newest first", async () => {
    const row = await scoreLaunch(db, ws, launch, "", { ask: answer({ need: 14, proof: -3, goal: Number.NaN }), now: new Date(NOW.getTime() + 120_000) });
    expect(row.report.checks.find((c) => c.id === "need")?.score).toBe(10);
    expect(row.report.checks.find((c) => c.id === "proof")?.score).toBe(0);
    expect(row.report.checks.find((c) => c.id === "goal")?.score).toBe(0);
    const all = await listLaunchScores(db, launch.id);
    expect(all).toHaveLength(3);
    expect(all[0]?.id).toBe(row.id);
    expect((await latestScores(db, ws.id)).get(launch.id)).toBe(row.report.score);
  });

  it("does not spend a Claude action on a launch that already happened", async () => {
    const past = await addLaunch({ launchDate: "2026-12-01" });
    const before = asked.length;
    await expect(scoreLaunch(db, ws, past, "", { ask: answer(), now: NOW })).rejects.toThrow(LaunchScoreError);
    expect(asked).toHaveLength(before);
  });

  it("goes away with its launch", async () => {
    const gone = await addLaunch();
    await scoreLaunch(db, ws, gone, "", { ask: answer(), now: NOW });
    await db.delete(launches).where(eq(launches.id, gone.id));
    expect(await db.select().from(launchScores).where(eq(launchScores.launchId, gone.id))).toEqual([]);
  });
});

describe("what to fix first", () => {
  const checks = LAUNCH_CHECKS.map((id) => ({ id, score: scores[id], why: "", fix: `Fix ${id}.` }));

  it("is the three lowest checks, with the most each could add to the score", () => {
    expect(fixFirst(checks).map((c) => [c.id, c.upTo])).toEqual([
      ["proof", 11],
      ["reach", 10],
      ["goal", 9],
    ]);
    expect(fixFirst(checks.map((c) => ({ ...c, score: 9 })))).toEqual([]);
  });

  it("has words for every check and score, with no dashes", () => {
    for (const id of LAUNCH_CHECKS) expect(LAUNCH_CHECK_INFO[id].label).toBeTruthy();
    expect([20, 55, 80].map(scoreWord)).toEqual(["Unlikely as it stands", "Could go either way", "Good chance"]);
  });
});
