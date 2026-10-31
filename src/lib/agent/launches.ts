import { and, eq } from "drizzle-orm";
import type { Db } from "../db";
import { launches, tasks, type Launch, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { logActivity } from "../store";
import { localDate } from "../time";
import type { Contact, IntegrationId } from "../types";
import { buildPlan } from "./planner";

export type NewLaunch = {
  name: string;
  product: string;
  audience: string;
  goal: string;
  voice: string;
  launchDate: string;
  channels: IntegrationId[];
  contacts: Contact[];
};

export async function createLaunch(db: Db, workspace: Workspace, input: NewLaunch, now = new Date()): Promise<Launch> {
  const launch: Launch = {
    id: newId("lch"),
    workspaceId: workspace.id,
    ...input,
    status: "active",
    plannedBy: null,
    createdAt: now,
  };
  await db.insert(launches).values(launch);
  await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, message: `Created ${launch.name}.`, at: now });
  return planLaunch(db, workspace, launch, now);
}

/**
 * Builds the plan for a launch. Replanning replaces tasks that have not been
 * drafted yet and keeps everything the agent already drafted.
 */
export async function planLaunch(db: Db, workspace: Workspace, launch: Launch, now = new Date()): Promise<Launch> {
  const today = localDate(now, workspace.timezone);
  const plan = await buildPlan(launch, today);

  await db.delete(tasks).where(and(eq(tasks.launchId, launch.id), eq(tasks.status, "planned")));
  if (plan.tasks.length > 0) {
    await db.insert(tasks).values(
      plan.tasks.map((t) => ({
        id: newId("tsk"),
        launchId: launch.id,
        offsetDays: t.offsetDays,
        dueDate: t.dueDate,
        dueTime: t.time,
        channel: t.channel,
        kind: t.kind,
        title: t.title,
        brief: t.brief,
        status: "planned" as const,
        createdAt: now,
      })),
    );
  }
  const [updated] = await db
    .update(launches)
    .set({ plannedBy: plan.by })
    .where(eq(launches.id, launch.id))
    .returning();

  await logActivity(db, {
    workspaceId: workspace.id,
    launchId: launch.id,
    message:
      plan.tasks.length === 0
        ? "No tasks fit before the launch date with the tools you picked. Add tools or move the date."
        : `Planned ${plan.tasks.length} tasks ${plan.by === "claude" ? "with Claude" : "from the starter playbook"}.`,
    level: plan.tasks.length === 0 ? "warning" : "info",
    at: now,
  });
  return updated ?? launch;
}
