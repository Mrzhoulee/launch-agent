import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Ask = { system: string; prompt: string; feature: string; purpose?: string };
const asked: Ask[] = [];
let plan: unknown;
let draft: Record<string, unknown>;
vi.mock("./claude", async (original) => ({
  ...(await original<typeof import("./claude")>()),
  askStructured: async (opts: Ask) => {
    asked.push(opts);
    return opts.feature === "plan" ? plan : draft;
  },
}));

import { splitWhy } from "../brief";
import { getDb, type Db } from "../db";
import { actions, activity, tasks, workspaces, type Launch, type Workspace } from "../db/schema";
import { createWorkspace, upsertConnection } from "../store";
import type { IntegrationId } from "../types";
import { createLaunch, planLaunch, type NewLaunch } from "./launches";
import { goalPace, keepFocus, type PlannedTask } from "./planner";
import { runAgent } from "./runner";

/** What the plan and the drafts are told, and what is kept from the answer. Claude is played by the mock above. */

const env = { ...process.env };
let db: Db;
let ws: Workspace;

const input = (channels: IntegrationId[]): NewLaunch => ({
  name: "Bookly",
  type: "growth",
  product: "Booking pages for coaches",
  audience: "Coaches who book calls by email",
  goal: "100 users in 1 month",
  goalTarget: 100,
  voice: "",
  link: "https://bookly.example",
  launchDate: "2027-02-01",
  channels,
  contacts: [],
});

const task = (offsetDays: number, channel: IntegrationId, kind: string, title: string) => ({ offsetDays, time: "10:00", channel, kind, title, brief: `Brief for ${title}`, why: `Coaches see ${title}` });
const planned = (channel: IntegrationId, n: number): PlannedTask => ({ offsetDays: n, dueDate: `2027-02-${String(n + 1).padStart(2, "0")}`, time: "10:00", channel, kind: "post", title: `${channel} ${n}`, brief: "" });

beforeAll(async () => {
  db = await getDb();
  process.env.ANTHROPIC_API_KEY = "test";
  process.env.DEMO_MODE = "false";
  ws = await createWorkspace(db, { name: "Bookly", timezone: "Asia/Bangkok" });
  [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "linkedin", secrets: { accessToken: "a" }, connected: true });
});
afterAll(() => {
  process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
  process.env.DEMO_MODE = env.DEMO_MODE;
});
beforeEach(() => {
  asked.length = 0;
  plan = { tasks: [task(0, "linkedin", "post", "The booking mess"), task(1, "reddit", "listing", "How coaches book"), task(2, "x", "post", "Not connected")], phases: [], prep: [] };
});

describe("a plan built around the goal and the connected tools", () => {
  let launch: Launch;

  it("asks Claude to plan only for tools that are ready, with the goal as a pace", async () => {
    launch = await createLaunch(db, ws, input(["linkedin", "x", "reddit", "mailchimp"]), { now: new Date("2027-01-31T20:00:00Z") });
    if (!(await db.select().from(tasks).where(eq(tasks.launchId, launch.id))).length) await planLaunch(db, ws, launch, new Date("2027-01-31T20:00:00Z"));
    const ask = asked.find((a) => a.feature === "plan")!;
    expect(ask.prompt).toContain("- linkedin (");
    expect(ask.prompt).toContain("- reddit (");
    expect(ask.prompt).not.toContain("- x (");
    expect(ask.prompt).not.toContain("- mailchimp (");
    expect(ask.prompt).toContain("The number to reach is 100. This plan covers 28 days, so that is about 25 a week");
    expect(ask.system).toContain("The plan has one job: reach the goal.");
  });

  it("saves why each task helps, and says which tools it left out", async () => {
    const saved = await db.select().from(tasks).where(eq(tasks.launchId, launch.id));
    expect(saved.map((t) => t.channel).sort()).toEqual(["linkedin", "reddit"]);
    expect(splitWhy(saved.find((t) => t.channel === "linkedin")!.brief).why).toBe("Coaches see The booking mess");
    const log = await db.select().from(activity).where(and(eq(activity.workspaceId, ws.id), eq(activity.launchId, launch.id)));
    expect(log.map((l) => l.message).join("\n")).toContain("Left out X and Mailchimp, because they are not connected.");
  });

  it("drafts with the tool's playbook, keeps the design's words, and does not repeat itself", async () => {
    draft = { text: "Three emails to book one call.\n\nThat was my Monday.", design: { headline: "Three emails to book one call", sub: "", points: [] } };
    await runAgent(db, ws, { trigger: "manual", now: new Date("2027-01-31T20:00:00Z"), horizonHours: 12 });
    const [first] = await db.select().from(actions).where(eq(actions.launchId, launch.id));
    expect(first).toMatchObject({ integrationId: "linkedin", assets: [{ type: "design", copy: { headline: "Three emails to book one call", sub: "", points: [] } }] });
    const ask = asked.find((a) => a.feature === "drafts")!;
    expect(ask.prompt).toContain("How to write it for LinkedIn:");
    expect(ask.prompt).toContain("Also write design");
    expect(ask.prompt).not.toContain("Already written for this launch");

    asked.length = 0;
    draft = { title: "How do you book calls?", tagline: "", body: "I tried three ways.", firstComment: "", subreddit: "r/lifecoaching" };
    await runAgent(db, ws, { trigger: "manual", now: new Date("2027-02-01T20:00:00Z"), horizonHours: 12 });
    const reddit = (await db.select().from(actions).where(eq(actions.launchId, launch.id))).find((a) => a.integrationId === "reddit")!;
    expect(reddit.payload).toMatchObject({ kind: "listing", subreddit: "lifecoaching" });
    expect(reddit.assets).toEqual([]);
    const second = asked.find((a) => a.feature === "drafts")!;
    expect(second.prompt).toContain("Already written for this launch");
    expect(second.prompt).toContain("- LinkedIn: Three emails to book one call. That was my Monday.");
  });

  it("tells a new plan what was already done", async () => {
    asked.length = 0;
    plan = { tasks: [task(6, "linkedin", "post", "A new angle")], phases: [], prep: [] };
    await planLaunch(db, ws, launch, new Date("2027-02-02T20:00:00Z"));
    expect(asked[0]!.prompt).toContain("Already written or planned for this launch");
    expect(asked[0]!.prompt).toContain("- Reddit: How coaches book");
  });
});

describe("holding a plan to the focus tools", () => {
  it("gives other tools a small share, spread over the plan", () => {
    const list = [...Array.from({ length: 6 }, (_, i) => planned("linkedin", i)), ...Array.from({ length: 12 }, (_, i) => planned("slack", i))];
    const kept = keepFocus(list, { focus: ["linkedin"] });
    expect(kept.filter((t) => t.channel === "linkedin")).toHaveLength(6);
    const other = kept.filter((t) => t.channel === "slack").map((t) => t.offsetDays);
    expect(other).toEqual([0, 4, 8]);
  });

  it("leaves a plan alone when nobody picked a focus tool", () => {
    const list = Array.from({ length: 9 }, (_, i) => planned("slack", i));
    expect(keepFocus(list, { focus: [] })).toHaveLength(9);
  });

  it("lists on Product Hunt once, also across plans", () => {
    const list = [planned("product_hunt", 1), planned("product_hunt", 8), planned("linkedin", 2)];
    expect(keepFocus(list, { focus: ["product_hunt", "linkedin"] }).map((t) => t.title)).toEqual(["product_hunt 1", "linkedin 2"]);
    expect(keepFocus(list, { focus: ["product_hunt", "linkedin"] }, [{ title: "Listing", channel: "product_hunt" }]).map((t) => t.title)).toEqual(["linkedin 2"]);
  });
});

describe("the goal as a pace", () => {
  it("reads the number from the goal when none was given", () => {
    expect(goalPace({ goal: "200 users in a month", goalTarget: null, type: "growth", launchDate: "2027-02-01" }, "2027-02-01")).toContain("about 50 a week");
  });
  it("says nothing about a goal without a number", () => {
    expect(goalPace({ goal: "Get known", goalTarget: null, type: "growth", launchDate: "2027-02-01" }, "2027-02-01")).toBe("");
  });
});
