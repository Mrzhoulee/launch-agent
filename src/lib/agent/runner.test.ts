import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { importContacts, updateContact, listContacts } from "../contact-book";
import { getDb, type Db } from "../db";
import { actions, launches, links, tasks, workspaces, type Workspace } from "../db/schema";
import { createWorkspace, getWorkspaceById, upsertConnection } from "../store";
import { dispatchDue, runAction } from "./dispatch";
import { addTask, createLaunch, duplicateLaunch, moveLaunchDate, type NewLaunch } from "./launches";
import { runAgent, tick } from "./runner";

// 02:00 on Nov 2 in Bangkok, inside default quiet hours.
const NIGHT = new Date("2026-11-01T19:00:00Z");
// 12:00 on Nov 2 in Bangkok.
const NOON = new Date("2026-11-02T05:00:00Z");
// 23:00 on Nov 2 in Bangkok, inside quiet hours again.
const LATE = new Date("2026-11-02T16:00:00Z");

const base: NewLaunch = {
  name: "Acme Analytics",
  type: "product",
  product: "A dashboard that explains why revenue moved",
  audience: "B2B SaaS founders",
  goal: "200 trial signups in week one",
  goalTarget: 200,
  voice: "",
  link: "",
  launchDate: "2026-11-14",
  channels: ["gmail", "google_calendar", "slack", "discord", "x"],
  contacts: [
    { name: "Mia Chen", email: "mia@example.com" },
    { name: "Sam Ortiz", email: "sam@example.com" },
  ],
};

let db: Db;
let ws: Workspace;
let launchId: string;

async function fresh(id: string) {
  return (await getWorkspaceById(db, id))!;
}

describe("the agent", () => {
  beforeAll(async () => {
    db = await getDb();
    ws = await createWorkspace(db, { name: "Acme", timezone: "Asia/Bangkok" });
    const launch = await createLaunch(db, ws, base, { now: NIGHT });
    launchId = launch.id;
  });

  it("plans only tasks that have not passed and adds a readiness checklist", async () => {
    const planned = await db.select().from(tasks).where(eq(tasks.launchId, launchId));
    expect(planned.length).toBeGreaterThan(5);
    expect(planned.every((t) => t.dueDate >= "2026-11-02")).toBe(true);
    expect(planned.some((t) => t.title === "Team kickoff")).toBe(false);
  });

  it("drafts what is coming up and queues it, approving trusted tools", async () => {
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "google_calendar", trust: "auto" });
    const run = await runAgent(db, await fresh(ws.id), { trigger: "manual", now: NIGHT });
    const rows = await db.select().from(actions).where(eq(actions.launchId, launchId));

    const emails = rows.filter((r) => r.kind === "email");
    expect(emails).toHaveLength(2);
    expect(emails.every((e) => e.status === "pending")).toBe(true);
    expect(rows.find((r) => r.kind === "event")?.status).toBe("approved");
    expect(run.stats).toMatchObject({ drafted: 3, waiting: 2, autoApproved: 1, sent: 0 });
    expect(run.summary).toContain("2 need your OK");
  });

  it("never drafts the same task twice", async () => {
    const before = await db.select().from(actions).where(eq(actions.launchId, launchId));
    await runAgent(db, await fresh(ws.id), { trigger: "schedule", now: NIGHT });
    expect(await db.select().from(actions).where(eq(actions.launchId, launchId))).toHaveLength(before.length);
  });

  it("holds sends during quiet hours and sends when they end", async () => {
    const [email] = await db.select().from(actions).where(and(eq(actions.launchId, launchId), eq(actions.kind, "email"))).limit(1);
    await db.update(actions).set({ status: "approved" }).where(eq(actions.id, email!.id));

    expect(await dispatchDue(db, await fresh(ws.id), { now: LATE })).toMatchObject({ sent: 0, held: 2 });
    expect(await dispatchDue(db, await fresh(ws.id), { now: NOON })).toMatchObject({ sent: 2, held: 0 });

    const done = await db.select().from(actions).where(and(eq(actions.launchId, launchId), eq(actions.status, "executed")));
    expect(done.every((d) => d.result?.simulated)).toBe(true);
    expect(await runAction(db, await fresh(ws.id), email!.id, { now: NOON })).toBeUndefined();
  });

  it("does nothing while paused", async () => {
    await db.update(workspaces).set({ paused: true }).where(eq(workspaces.id, ws.id));
    const run = await runAgent(db, await fresh(ws.id), { trigger: "schedule", now: NOON });
    expect(run.summary).toContain("Paused");
    await db.update(workspaces).set({ paused: false }).where(eq(workspaces.id, ws.id));
  });

  it("runs from the scheduler tick", async () => {
    const result = await tick(db, ws.id, NOON);
    expect(result.summary).not.toBeNull();
  });
});

describe("drafting details", () => {
  it("fills the sender name, adds tracked links and skips do not contact", async () => {
    const w = await createWorkspace(db, { name: "Beta", timezone: "Asia/Bangkok" });
    await db.update(workspaces).set({ senderName: "Otto" }).where(eq(workspaces.id, w.id));
    await importContacts(db, w.id, "name,email\nMia Chen,mia@example.com\nSam Ortiz,sam@example.com");
    const sam = (await listContacts(db, w.id)).find((c) => c.email === "sam@example.com")!;
    await updateContact(db, w.id, sam.id, { doNotContact: true });

    const launch = await createLaunch(db, w, { ...base, launchDate: "2026-11-02", link: "https://acme.example/launch" }, { now: NIGHT });
    await runAgent(db, await fresh(w.id), { trigger: "manual", now: NIGHT });
    const rows = await db.select().from(actions).where(eq(actions.launchId, launch.id));

    const emails = rows.filter((r) => r.payload.kind === "email");
    expect(emails.map((e) => (e.payload.kind === "email" ? e.payload.to : ""))).toEqual(["mia@example.com"]);
    expect(JSON.stringify(emails[0]!.payload)).toContain("Otto");
    expect(JSON.stringify(emails[0]!.payload)).not.toContain("[Your name]");

    const announcement = rows.find((r) => r.integrationId === "x" && r.payload.kind === "post" && r.payload.text.includes("/r/"));
    expect(announcement).toBeDefined();
    const [link] = await db.select().from(links).where(eq(links.actionId, announcement!.id));
    expect(link!.url).toContain("utm_source=x");
    expect(link!.url).toContain("utm_campaign=acme-analytics");
  });
});

describe("free plan tools", () => {
  it("keeps only the tools the Free plan includes", async () => {
    const w = await createWorkspace(db, { name: "Delta", timezone: "UTC" });
    const launch = await createLaunch(db, w, { ...base, launchDate: "2099-06-30" });
    expect(launch.channels).toEqual(["gmail", "google_calendar", "discord", "x"]);
    await expect(createLaunch(db, w, { ...base, launchDate: "2099-06-30", channels: ["slack"] })).rejects.toThrow(/Starter and up/);
  });

  it("plans LinkedIn on paid plans", async () => {
    const w = await createWorkspace(db, { name: "Epsilon", timezone: "UTC" });
    await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, w.id));
    const launch = await createLaunch(db, { ...w, plan: "starter", planStatus: "active" }, { ...base, launchDate: "2099-06-30", channels: ["linkedin", "x"] });
    expect(launch.channels).toEqual(["linkedin", "x"]);
  });
});

describe("plan changes", () => {
  it("moves the launch date with the plan, duplicates launches and adds custom tasks", async () => {
    const created = await createWorkspace(db, { name: "Gamma", timezone: "UTC" });
    await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, created.id));
    const w = (await fresh(created.id))!;
    const launch = await createLaunch(db, w, { ...base, launchDate: "2099-06-30" });
    const before = await db.select().from(tasks).where(eq(tasks.launchId, launch.id));
    const kickoff = before.find((t) => t.title === "Team kickoff")!;

    await moveLaunchDate(db, w, launch, "2099-07-07");
    const [moved] = await db.select().from(tasks).where(eq(tasks.id, kickoff.id));
    expect(moved!.dueDate).toBe("2099-06-16");
    expect(moved!.offsetDays).toBe(kickoff.offsetDays);

    const custom = await addTask(db, w, { ...launch, launchDate: "2099-07-07" }, {
      date: "2099-07-01",
      time: "15:00",
      channel: "slack",
      kind: "message",
      title: "Investor update",
      brief: "Tell investors the date.",
    });
    expect(custom.offsetDays).toBe(-6);

    const copy = await duplicateLaunch(db, w, { ...launch, launchDate: "2099-07-07" }, { name: "Acme 2", launchDate: "2099-09-01" });
    const copied = await db.select().from(tasks).where(eq(tasks.launchId, copy.id));
    expect(copied.length).toBe(before.length + 1);
    expect(copied.find((t) => t.title === "Investor update")!.dueDate).toBe("2099-08-26");
  });
});

describe("archived launches", () => {
  it("sends nothing for an archived launch, and sends again once it is restored", async () => {
    const d = await getDb();
    const w = await createWorkspace(d, { name: "Zeta", timezone: "Asia/Bangkok" });
    const launch = await createLaunch(d, w, base, { now: NIGHT });
    await runAgent(d, (await getWorkspaceById(d, w.id))!, { trigger: "manual", now: NIGHT });
    await d.update(actions).set({ status: "approved" }).where(eq(actions.launchId, launch.id));

    await d.update(launches).set({ status: "done" }).where(eq(launches.id, launch.id));
    expect(await dispatchDue(d, (await getWorkspaceById(d, w.id))!, { now: NOON })).toMatchObject({ sent: 0, failed: 0, held: 0 });

    await d.update(launches).set({ status: "active" }).where(eq(launches.id, launch.id));
    expect((await dispatchDue(d, (await getWorkspaceById(d, w.id))!, { now: NOON })).sent).toBeGreaterThan(0);
  });
});
