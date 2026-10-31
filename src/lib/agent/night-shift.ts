import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db";
import { actions, launches, runs, tasks, workspaces, type Run, type RunStats, type Workspace } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import { newId } from "../ids";
import { listConnections, logActivity } from "../store";
import { localDate, localHour, zonedToInstant } from "../time";
import { dispatchDue } from "./dispatch";
import { draftTask } from "./drafter";

/** How far ahead the night shift drafts. Two days gives a full morning to review. */
export const HORIZON_HOURS = 48;

/**
 * The overnight run. For every active launch it drafts each task due in the next
 * 48 hours, queues the drafts for approval (or approves them when the tool is set
 * to send automatically), then sends anything approved whose time has come.
 */
export async function runNightShift(
  db: Db,
  workspace: Workspace,
  opts: { trigger: "schedule" | "manual"; now?: Date; horizonHours?: number },
): Promise<Run> {
  const now = opts.now ?? new Date();
  const horizon = new Date(now.getTime() + (opts.horizonHours ?? HORIZON_HOURS) * 3_600_000);
  const tz = workspace.timezone;
  const today = localDate(now, tz);

  const run: Run = {
    id: newId("run"),
    workspaceId: workspace.id,
    trigger: opts.trigger,
    startedAt: now,
    finishedAt: null,
    summary: null,
    stats: null,
  };
  await db.insert(runs).values(run);

  const stats: RunStats = { launches: 0, drafted: 0, waiting: 0, autoApproved: 0, sent: 0, failed: 0 };
  const trust = await listConnections(db, workspace.id);

  const active = await db
    .select()
    .from(launches)
    .where(and(eq(launches.workspaceId, workspace.id), eq(launches.status, "active")));

  for (const launch of active) {
    const planned = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.launchId, launch.id), eq(tasks.status, "planned")))
      .orderBy(asc(tasks.dueDate), asc(tasks.dueTime));

    const due = planned.filter((t) => zonedToInstant(t.dueDate, t.dueTime, tz) <= horizon);
    if (due.length === 0) continue;
    stats.launches++;

    for (const task of due) {
      // Claim the task so two runs can never draft it twice. Released again if drafting fails.
      const [claimed] = await db
        .update(tasks)
        .set({ status: "drafted" })
        .where(and(eq(tasks.id, task.id), eq(tasks.status, "planned")))
        .returning({ id: tasks.id });
      if (!claimed) continue;

      try {
        const draft = await draftTask(launch, task, today);
        const at = zonedToInstant(task.dueDate, task.dueTime, tz);
        const scheduledFor = at < now ? now : at;
        const auto = trust.get(task.channel)?.trust === "auto";

        if (draft.payloads.length > 0) {
          await db.insert(actions).values(
            draft.payloads.map((payload) => ({
              id: newId("acn"),
              workspaceId: workspace.id,
              launchId: launch.id,
              taskId: task.id,
              runId: run.id,
              integrationId: task.channel,
              kind: task.kind,
              payload,
              status: auto ? ("approved" as const) : ("pending" as const),
              scheduledFor,
              createdAt: now,
              decidedAt: auto ? now : null,
            })),
          );
        }
        stats.drafted += draft.payloads.length;
        if (auto) stats.autoApproved += draft.payloads.length;
        else stats.waiting += draft.payloads.length;
      } catch (err) {
        await db.update(tasks).set({ status: "planned" }).where(eq(tasks.id, task.id));
        stats.failed++;
        await logActivity(db, {
          workspaceId: workspace.id,
          launchId: launch.id,
          runId: run.id,
          level: "error",
          message: `Could not draft "${task.title}" for ${CATALOG[task.channel].name}: ${err instanceof Error ? err.message : String(err)}`,
          at: now,
        });
      }
    }

    await logActivity(db, {
      workspaceId: workspace.id,
      launchId: launch.id,
      runId: run.id,
      message: `Night shift drafted ${due.length} ${due.length === 1 ? "task" : "tasks"} for ${launch.name}.`,
      at: now,
    });
  }

  const sent = await dispatchDue(db, workspace, { now, runId: run.id });
  stats.sent = sent.sent;
  stats.failed += sent.failed;

  const summary = summarize(stats);
  const [finished] = await db
    .update(runs)
    .set({ finishedAt: new Date(), summary, stats })
    .where(eq(runs.id, run.id))
    .returning();
  return finished ?? { ...run, summary, stats };
}

export function summarize(s: RunStats): string {
  if (s.drafted === 0 && s.sent === 0 && s.failed === 0) {
    return "Nothing new to draft. Everything due in the next two days is already in your queue.";
  }
  const parts: string[] = [];
  if (s.drafted > 0) {
    parts.push(`Drafted ${s.drafted} ${s.drafted === 1 ? "item" : "items"} across ${s.launches} ${s.launches === 1 ? "launch" : "launches"}.`);
  }
  if (s.waiting > 0) parts.push(`${s.waiting} ${s.waiting === 1 ? "needs" : "need"} your OK.`);
  if (s.autoApproved > 0) parts.push(`${s.autoApproved} approved by your rules.`);
  if (s.sent > 0) parts.push(`${s.sent} went out.`);
  if (s.failed > 0) parts.push(`${s.failed} hit a problem. Check the activity log.`);
  return parts.join(" ");
}

/**
 * Called every hour by the scheduler. Sends approved work that is due and
 * starts the night shift once per night at the workspace's chosen hour.
 */
export async function tick(db: Db, workspace: Workspace, now: Date = new Date()) {
  const tz = workspace.timezone;
  const today = localDate(now, tz);
  if (localHour(now, tz) >= workspace.nightHour && workspace.lastNightRun !== today) {
    // Claim tonight's run first so overlapping ticks do not both start one.
    const claimed = await db
      .update(workspaces)
      .set({ lastNightRun: today })
      .where(
        and(
          eq(workspaces.id, workspace.id),
          workspace.lastNightRun ? eq(workspaces.lastNightRun, workspace.lastNightRun) : isNull(workspaces.lastNightRun),
        ),
      )
      .returning({ id: workspaces.id });
    if (claimed.length > 0) {
      const run = await runNightShift(db, workspace, { trigger: "schedule", now });
      return { nightShift: run.summary, sent: run.stats?.sent ?? 0 };
    }
  }
  const sent = await dispatchDue(db, workspace, { now });
  return { nightShift: null, sent: sent.sent };
}

/** Pending items, oldest first, for the morning queue. */
export async function pendingFor(db: Db, workspaceId: string, launchIds?: string[]) {
  return db
    .select()
    .from(actions)
    .where(
      and(
        eq(actions.workspaceId, workspaceId),
        eq(actions.status, "pending"),
        launchIds?.length ? inArray(actions.launchId, launchIds) : undefined,
      ),
    )
    .orderBy(asc(actions.scheduledFor));
}
