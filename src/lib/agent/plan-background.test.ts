import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const buildPlan = vi.hoisted(() => vi.fn());
vi.mock("./planner", async (orig) => ({ ...(await orig<typeof import("./planner")>()), buildPlan }));

import { assertClaudeRoom, monthKey } from "../billing/usage";
import { getDb, type Db } from "../db";
import { activity, launches, tasks, usage, type Launch, type Workspace } from "../db/schema";
import { createWorkspace, getWorkspaceById } from "../store";
import { createLaunch, planInBackground, planState } from "./launches";

let db: Db;
let ws: Workspace;
const make = () =>
  createLaunch(
    db,
    ws,
    { name: "Fylla", type: "product", product: "Forms", audience: "Teams", goal: "300 signups", goalTarget: 300, voice: "", link: "", launchDate: "2099-01-15", channels: ["x"], contacts: [] },
    { plan: "later" },
  );
const steps = (l: Launch) => db.select().from(tasks).where(eq(tasks.launchId, l.id));
const row = async (l: Launch) => (await db.select().from(launches).where(eq(launches.id, l.id)))[0];

describe("planning after the page has moved on", () => {
  beforeEach(async () => {
    db = await getDb();
    ws = (await getWorkspaceById(db, (await createWorkspace(db, { name: "Later", timezone: "UTC" })).id))!;
    buildPlan.mockReset();
  });

  it("creates the launch without waiting for Claude, then fills in the plan", async () => {
    buildPlan.mockResolvedValue({
      tasks: [{ offsetDays: 0, dueDate: "2099-01-15", time: "09:00", channel: "x", kind: "post", title: "Launch post", brief: "Say it" }],
      by: "claude",
      phases: [],
      prep: [],
    });
    const launch = await make();
    expect(buildPlan).not.toHaveBeenCalled();
    expect(planState((await row(launch))!, 0, false)).toBe("building");

    await planInBackground(db, ws, launch);
    const planned = await steps(launch);
    expect(planned).toHaveLength(1);
    expect(planState((await row(launch))!, planned.length, false)).toBe("ready");
  });

  it("keeps the launch and says why when Claude fails", async () => {
    buildPlan.mockRejectedValue(new Error("Claude is busy right now."));
    const launch = await make();
    await planInBackground(db, ws, launch);
    expect(await row(launch)).toBeDefined();
    const log = await db.select().from(activity).where(eq(activity.launchId, launch.id));
    expect(log.find((e) => e.level === "error")?.message).toBe("The plan could not be built: Claude is busy right now.");
    expect(planState((await row(launch))!, 0, true)).toBe("failed");
  });

  it("stops saying it is building when the run was cut off", async () => {
    const launch = await make();
    expect(planState(launch, 0, false, new Date(launch.createdAt.getTime() + 7 * 60_000))).toBe("failed");
  });

  it("says no up front when there are no Claude actions left", async () => {
    await expect(assertClaudeRoom(db, ws)).resolves.toBeUndefined();
    ws = { ...ws, bonusActions: 0 };
    await db.insert(usage).values({ id: `${ws.id}:${monthKey()}`, workspaceId: ws.id, month: monthKey(), claudeActions: 1_000_000, bonusUsed: 0, updatedAt: new Date() });
    await expect(assertClaudeRoom(db, ws)).rejects.toThrow(/used all/);
    // Free actions from an offer or an invite still count.
    await expect(assertClaudeRoom(db, { ...ws, bonusActions: 5 })).resolves.toBeUndefined();
  });
});
