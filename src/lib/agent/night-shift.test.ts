import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { actions, tasks, workspaces, type Workspace } from "../db/schema";
import { getWorkspace, upsertConnection } from "../store";
import { createLaunch } from "./launches";
import { runAction, dispatchDue } from "./dispatch";
import { runNightShift, tick } from "./night-shift";

// 02:00 on Nov 2 in Bangkok.
const NIGHT = new Date("2026-11-01T19:00:00Z");
// 12:00 on Nov 2 in Bangkok.
const NOON = new Date("2026-11-02T05:00:00Z");

let db: Db;
let ws: Workspace;
let launchId: string;

describe("night shift", () => {
  beforeAll(async () => {
    db = await getDb();
    const created = await getWorkspace(db);
    await db.update(workspaces).set({ timezone: "Asia/Bangkok" }).where(eq(workspaces.id, created.id));
    ws = { ...created, timezone: "Asia/Bangkok" };

    const launch = await createLaunch(
      db,
      ws,
      {
        name: "Acme Analytics",
        product: "A dashboard that explains why revenue moved",
        audience: "B2B SaaS founders",
        goal: "200 trial signups in week one",
        voice: "",
        launchDate: "2026-11-12",
        channels: ["gmail", "google_calendar", "slack", "discord", "x"],
        contacts: [
          { name: "Mia Chen", email: "mia@example.com" },
          { name: "Sam Ortiz", email: "sam@example.com" },
        ],
      },
      NIGHT,
    );
    launchId = launch.id;
  });

  it("plans only tasks that have not passed", async () => {
    const planned = await db.select().from(tasks).where(eq(tasks.launchId, launchId));
    expect(planned.length).toBeGreaterThan(5);
    expect(planned.every((t) => t.dueDate >= "2026-11-02")).toBe(true);
    expect(planned.some((t) => t.title === "Team kickoff")).toBe(false);
  });

  it("drafts what is due in the next two days and queues it for approval", async () => {
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "google_calendar", trust: "auto" });

    const run = await runNightShift(db, ws, { trigger: "manual", now: NIGHT });
    const rows = await db.select().from(actions).where(eq(actions.launchId, launchId));

    const emails = rows.filter((r) => r.kind === "email");
    expect(emails).toHaveLength(2);
    expect(emails.every((e) => e.status === "pending")).toBe(true);
    expect(emails.map((e) => (e.payload.kind === "email" ? e.payload.to : "")).sort()).toEqual([
      "mia@example.com",
      "sam@example.com",
    ]);

    const event = rows.find((r) => r.kind === "event");
    expect(event?.status).toBe("approved");

    expect(run.stats).toMatchObject({ drafted: 3, waiting: 2, autoApproved: 1, sent: 0 });
    expect(run.summary).toContain("2 need your OK");
  });

  it("never drafts the same task twice", async () => {
    const before = await db.select().from(actions).where(eq(actions.launchId, launchId));
    await runNightShift(db, ws, { trigger: "manual", now: NIGHT });
    const after = await db.select().from(actions).where(eq(actions.launchId, launchId));
    expect(after).toHaveLength(before.length);
  });

  it("sends approved work when it is due, simulated in demo mode", async () => {
    const [email] = await db
      .select()
      .from(actions)
      .where(and(eq(actions.launchId, launchId), eq(actions.kind, "email")))
      .limit(1);
    await db.update(actions).set({ status: "approved" }).where(eq(actions.id, email!.id));

    const early = await dispatchDue(db, ws, { now: NIGHT });
    expect(early.sent).toBe(0);

    const later = await dispatchDue(db, ws, { now: NOON });
    expect(later.sent).toBe(2);

    const done = await db.select().from(actions).where(eq(actions.status, "executed"));
    expect(done.every((d) => d.result?.simulated)).toBe(true);

    // A second attempt on an executed action does nothing.
    expect(await runAction(db, ws, email!.id, { now: NOON })).toBeUndefined();
  });

  it("runs the night shift once per night from the hourly tick", async () => {
    const fresh = await getWorkspace(db);
    const first = await tick(db, fresh, NIGHT);
    expect(first.nightShift).not.toBeNull();
    const again = await tick(db, await getWorkspace(db), NIGHT);
    expect(again.nightShift).toBeNull();
  });
});
