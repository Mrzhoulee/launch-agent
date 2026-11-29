import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db";
import { actions, contacts, launches, runs, tasks, type Run, type RunStats, type Workspace } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import { newId } from "../ids";
import { createTrackedLink, isHttpUrl } from "../links";
import { imageAsset, latestImage } from "../media";
import { getWorkspaceById, listConnections, listWorkspaces, logActivity } from "../store";
import { localDate, outsideQuietHours, zonedToInstant } from "../time";
import type { ActionPayload, IntegrationId } from "../types";
import { sendApprovalAlert } from "./alerts";
import { dispatchDue } from "./dispatch";
import { draftTask, fillSender, mapText } from "./drafter";

/**
 * The agent. It runs in the cloud on a schedule, so a launch keeps moving with
 * every laptop closed. Each run it drafts whatever is coming up within the
 * lookahead window, queues drafts for approval (or approves them when a tool is
 * trusted), sends approved work that is due, and pings the team when drafts wait.
 */
export async function runAgent(
  db: Db,
  workspace: Workspace,
  opts: { trigger: "schedule" | "manual"; now?: Date; horizonHours?: number },
): Promise<Run> {
  const now = opts.now ?? new Date();
  const tz = workspace.timezone;
  const today = localDate(now, tz);
  const horizon = new Date(now.getTime() + (opts.horizonHours ?? workspace.lookaheadHours) * 3_600_000);

  const run: Run = { id: newId("run"), workspaceId: workspace.id, trigger: opts.trigger, startedAt: now, finishedAt: null, summary: null, stats: null };
  await db.insert(runs).values(run);
  const stats: RunStats = { launches: 0, drafted: 0, waiting: 0, autoApproved: 0, sent: 0, failed: 0, held: 0 };

  if (workspace.paused) {
    const summary = "Paused. Nothing was drafted or sent.";
    const [finished] = await db.update(runs).set({ finishedAt: new Date(), summary, stats }).where(eq(runs.id, run.id)).returning();
    return finished ?? { ...run, summary, stats };
  }

  const trust = await listConnections(db, workspace.id);
  const blocked = new Set(
    (
      await db
        .select({ email: contacts.email })
        .from(contacts)
        .where(and(eq(contacts.workspaceId, workspace.id), eq(contacts.doNotContact, true)))
    ).map((r) => r.email.toLowerCase()),
  );

  const active = await db.select().from(launches).where(and(eq(launches.workspaceId, workspace.id), eq(launches.status, "active")));

  for (const launch of active) {
    const planned = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.launchId, launch.id), eq(tasks.status, "planned")))
      .orderBy(asc(tasks.dueDate), asc(tasks.dueTime));
    const due = planned.filter((t) => zonedToInstant(t.dueDate, t.dueTime, tz) <= horizon);
    if (due.length === 0) continue;
    stats.launches++;
    const reachable = launch.contacts.filter((c) => !blocked.has(c.email.toLowerCase()));
    const image = await latestImage(db, launch.id);

    for (const task of due) {
      // Claim the task so two runs can never draft it twice. Released again if drafting fails.
      const [claimed] = await db
        .update(tasks)
        .set({ status: "drafted" })
        .where(and(eq(tasks.id, task.id), eq(tasks.status, "planned")))
        .returning({ id: tasks.id });
      if (!claimed) continue;

      try {
        const asset = imageAsset(image, task.channel, task.kind);
        const draft = await draftTask({ workspace, launch, task, today, contacts: reachable, image: asset ? image?.description || "an image you prepared" : undefined });
        const dueAt = zonedToInstant(task.dueDate, task.dueTime, tz);
        const scheduledFor = outsideQuietHours(dueAt < now ? now : dueAt, tz, workspace.quietStart, workspace.quietEnd);
        const auto = trust.get(task.channel)?.trust === "auto";

        const rows = [];
        for (const raw of draft.payloads) {
          const id = newId("acn");
          const payload = await finishPayload(db, raw, { workspace, launchId: launch.id, launchName: launch.name, link: launch.link, actionId: id, channel: task.channel });
          rows.push({
            id,
            workspaceId: workspace.id,
            launchId: launch.id,
            taskId: task.id,
            runId: run.id,
            integrationId: task.channel,
            kind: task.kind,
            payload,
            assets: asset ? [asset] : [],
            status: auto ? ("approved" as const) : ("pending" as const),
            scheduledFor,
            createdAt: now,
            decidedAt: auto ? now : null,
          });
        }
        if (rows.length) await db.insert(actions).values(rows);

        stats.drafted += rows.length;
        if (auto) stats.autoApproved += rows.length;
        else stats.waiting += rows.length;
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
      message: `Claude drafted ${due.length} ${due.length === 1 ? "task" : "tasks"} for ${launch.name}.`,
      at: now,
    });
  }

  const sent = await dispatchDue(db, workspace, { now, runId: run.id });
  stats.sent = sent.sent;
  stats.failed += sent.failed;
  stats.held = sent.held;

  await sendApprovalAlert(db, workspace, now);

  const summary = summarize(stats);
  const [finished] = await db.update(runs).set({ finishedAt: new Date(), summary, stats }).where(eq(runs.id, run.id)).returning();
  return finished ?? { ...run, summary, stats };
}

/** Fills the sender name and swaps [link] for a tracked link with UTM tags. */
async function finishPayload(
  db: Db,
  raw: ActionPayload,
  ctx: { workspace: Workspace; launchId: string; launchName: string; link: string; actionId: string; channel: IntegrationId },
): Promise<ActionPayload> {
  let payload = fillSender(raw, ctx.workspace.senderName);
  if (ctx.link && isHttpUrl(ctx.link) && JSON.stringify(payload).includes("[link]")) {
    const tracked = await createTrackedLink(db, {
      workspaceId: ctx.workspace.id,
      launchId: ctx.launchId,
      actionId: ctx.actionId,
      channel: ctx.channel,
      destination: ctx.link,
      campaign: ctx.launchName,
    });
    payload = mapText(payload, (s) => s.replaceAll("[link]", tracked));
  }
  return payload;
}

export function summarize(s: RunStats): string {
  if (s.drafted === 0 && s.sent === 0 && s.failed === 0) {
    return s.held ? `Nothing new to draft. ${s.held} approved ${s.held === 1 ? "item waits" : "items wait"} for quiet hours to end.` : "No new drafts. Nothing is due soon enough to draft yet.";
  }
  const parts: string[] = [];
  if (s.drafted > 0) parts.push(`Drafted ${s.drafted} ${s.drafted === 1 ? "item" : "items"} across ${s.launches} ${s.launches === 1 ? "launch" : "launches"}.`);
  if (s.waiting > 0) parts.push(`${s.waiting} ${s.waiting === 1 ? "needs" : "need"} your OK.`);
  if (s.autoApproved > 0) parts.push(`${s.autoApproved} approved by your rules.`);
  if (s.sent > 0) parts.push(`${s.sent} went out.`);
  if (s.held) parts.push(`${s.held} held for quiet hours.`);
  if (s.failed > 0) parts.push(`${s.failed} hit a problem. Check the activity log.`);
  return parts.join(" ");
}

/** What the scheduler calls for one workspace. Reads fresh settings first. */
export async function tick(db: Db, workspaceId: string, now: Date = new Date()) {
  const workspace = await getWorkspaceById(db, workspaceId);
  if (!workspace) return { summary: null, sent: 0 };
  const run = await runAgent(db, workspace, { trigger: "schedule", now });
  return { summary: run.summary, sent: run.stats?.sent ?? 0 };
}

/** Runs the agent for every workspace. One failing workspace does not stop the others. */
export async function tickAll(db: Db, now: Date = new Date()) {
  const results: Array<{ workspaceId: string; summary: string | null; sent: number; error?: string }> = [];
  for (const workspace of await listWorkspaces(db)) {
    try {
      results.push({ workspaceId: workspace.id, ...(await tick(db, workspace.id, now)) });
    } catch (err) {
      console.error(`Agent run failed for ${workspace.id}`, err);
      results.push({ workspaceId: workspace.id, summary: null, sent: 0, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}

/** How often the scheduler is expected to run, for the status display. */
export const RUN_INTERVAL_MINUTES = 60;
