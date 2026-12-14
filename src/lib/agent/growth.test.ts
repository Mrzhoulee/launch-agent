import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { launches, tasks, workspaces, type Workspace } from "../db/schema";
import { createWorkspace, getWorkspaceById } from "../store";
import { createLaunch, renewGrowthPushes, type NewLaunch } from "./launches";
import { normalizePlan, summarizeTasks } from "./planner";
import { tick } from "./runner";

// Noon in UTC on these days.
const NOV_2 = new Date("2026-11-02T12:00:00Z");
const NOV_29 = new Date("2026-11-29T12:00:00Z");
const NOV_30 = new Date("2026-11-30T12:00:00Z");

const push: NewLaunch = {
  name: "Acme growth",
  type: "growth",
  product: "A dashboard that explains why revenue moved",
  audience: "B2B SaaS founders",
  goal: "50 new trials a month",
  goalTarget: 50,
  voice: "",
  link: "",
  launchDate: "2026-11-02",
  channels: ["gmail", "slack", "discord", "x", "linkedin"],
  contacts: [{ name: "Mia Chen", email: "mia@example.com" }],
};

let db: Db;

async function starterWorkspace(name: string): Promise<Workspace> {
  const created = await createWorkspace(db, { name, timezone: "UTC" });
  await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, created.id));
  return (await getWorkspaceById(db, created.id))!;
}

describe("growth pushes", () => {
  beforeAll(async () => {
    db = await getDb();
  });

  it("keeps every task inside the four weeks, starting on day 0", () => {
    const raw = [-5, 10, 27, 40].map((o) => ({ offsetDays: o, time: "09:00", channel: "x" as const, kind: "post" as const, title: `Post ${o}`, brief: "b" }));
    const out = normalizePlan(raw, { channels: ["x"], launchDate: "2026-11-02", type: "growth" }, "2026-11-02");
    expect(out.map((t) => t.offsetDays)).toEqual([0, 10, 27, 27]);
    expect(out.map((t) => t.dueDate)).toEqual(["2026-11-02", "2026-11-12", "2026-11-29", "2026-11-29"]);
  });

  it("sums a push up week by week", () => {
    const phases = summarizeTasks(
      [
        { offsetDays: 0, channel: "x" },
        { offsetDays: 8, channel: "gmail" },
        { offsetDays: 27, channel: "x" },
      ],
      "growth",
    );
    expect(phases.map((p) => p.title)).toEqual(["Week 1", "Week 2", "Week 4"]);
  });

  it("plans steady work in every one of the four weeks", async () => {
    const w = await starterWorkspace("Growth Co");
    const launch = await createLaunch(db, w, push, { now: NOV_2 });
    const planned = await db.select().from(tasks).where(eq(tasks.launchId, launch.id));
    expect(planned.length).toBeGreaterThan(10);
    expect(Math.min(...planned.map((t) => t.offsetDays))).toBe(0);
    expect(Math.max(...planned.map((t) => t.offsetDays))).toBeLessThanOrEqual(27);
    expect(new Set(planned.map((t) => Math.floor(t.offsetDays / 7)))).toEqual(new Set([0, 1, 2, 3]));
    expect(launch.planSummary?.map((p) => p.title)).toEqual(["Week 1", "Week 2", "Week 3", "Week 4"]);
  });

  it("plans the next four weeks once the push is over, and only once", async () => {
    const w = await starterWorkspace("Renew Co");
    const launch = await createLaunch(db, w, push, { now: NOV_2 });

    expect(await renewGrowthPushes(db, w, NOV_29)).toBe(0);
    expect(await renewGrowthPushes(db, w, NOV_30)).toBe(1);
    const [row] = await db.select().from(launches).where(eq(launches.id, launch.id));
    expect(row!.launchDate).toBe("2026-11-30");
    const next = await db.select().from(tasks).where(eq(tasks.launchId, launch.id));
    expect(next.every((t) => t.dueDate >= "2026-11-30" && t.dueDate <= "2026-12-27")).toBe(true);
    expect(next.some((t) => t.dueDate >= "2026-12-21")).toBe(true);

    expect(await renewGrowthPushes(db, w, NOV_30)).toBe(0);
  });

  it("renews from the scheduled run, and leaves launches and paused pushes alone", async () => {
    const w = await starterWorkspace("Mixed Co");
    const growing = await createLaunch(db, w, push, { now: NOV_2 });
    const paused = await createLaunch(db, w, { ...push, name: "Paused push" }, { now: NOV_2 });
    await db.update(launches).set({ status: "paused" }).where(eq(launches.id, paused.id));
    const product = await createLaunch(db, w, { ...push, type: "product", name: "Old launch", launchDate: "2026-11-03" }, { now: NOV_2 });

    await tick(db, w.id, NOV_30);
    const dates = Object.fromEntries((await db.select().from(launches).where(eq(launches.workspaceId, w.id))).map((l) => [l.id, l.launchDate]));
    expect(dates[growing.id]).toBe("2026-11-30");
    expect(dates[paused.id]).toBe("2026-11-02");
    expect(dates[product.id]).toBe("2026-11-03");
  });
});
