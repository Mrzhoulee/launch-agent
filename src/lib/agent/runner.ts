import { and, asc, desc, eq } from "drizzle-orm";
import type { Db } from "../db";
import { makeDesigns } from "../design/make";
import { LimitError, lockedToolMessage, toolAllowed } from "../billing/usage";
import { actions, contacts, launches, runs, tasks, type Connection, type Launch, type Run, type RunStats, type Task, type Workspace } from "../db/schema";
import { ALWAYS_ASK, CATALOG } from "../integrations/catalog";
import { newId } from "../ids";
import { createTrackedLink, isHttpUrl } from "../links";
import { checkInbox, describeInboxRun } from "../inbox";
import { imageAsset, latestImage, type LatestImage } from "../media";
import { getWorkspaceById, listConnections, listWorkspaces, logActivity } from "../store";
import { daysBetween, localDate, outsideQuietHours, zonedToInstant } from "../time";
import type { ActionAsset, ActionPayload, Contact, IntegrationId } from "../types";
import { sendApprovalAlert } from "./alerts";
import { describe, dispatchDue } from "./dispatch";
import { draftTask, fillSender, mapText } from "./drafter";
import { ClaudeUnavailableError } from "./claude";
import { renewGrowthPushes } from "./launches";
import { queueDueFollowUps } from "../sales";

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
  let outOfActions: string | null = null;

  for (const launch of active) {
    if (outOfActions) break;
    const planned = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.launchId, launch.id), eq(tasks.status, "planned")))
      .orderBy(asc(tasks.dueDate), asc(tasks.dueTime));
    // Tools outside the plan, after a move to Free, are not drafted.
    const due = planned.filter((t) => zonedToInstant(t.dueDate, t.dueTime, tz) <= horizon && toolAllowed(workspace, t.channel));
    if (due.length === 0) continue;
    stats.launches++;
    const shared: DraftShared = {
      db,
      workspace,
      trust,
      reachable: launch.contacts.filter((c) => !blocked.has(c.email.toLowerCase())),
      image: await latestImage(db, launch.id),
      today,
      now,
      runId: run.id,
      recent: await recentDrafts(db, launch.id),
    };

    for (const task of due) {
      try {
        const done = await draftAndQueue(shared, launch, task);
        if (!done) continue;
        stats.drafted += done.count;
        if (done.auto) stats.autoApproved += done.count;
        else stats.waiting += done.count;
      } catch (err) {
        if (err instanceof LimitError || err instanceof ClaudeUnavailableError) {
          outOfActions = err instanceof ClaudeUnavailableError ? `Nothing was written: ${err.message}` : err.message;
          break;
        }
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
  if (outOfActions) {
    await logActivity(db, { workspaceId: workspace.id, runId: run.id, level: "warning", message: outOfActions, at: now });
  }

  // Before anything goes out and before the alert, so people approve the post together with its picture.
  await designs(db, workspace, { now, runId: run.id });

  const sent = await dispatchDue(db, workspace, { now, runId: run.id });
  stats.sent = sent.sent;
  stats.failed += sent.failed;
  stats.held = sent.held;

  // Sales follow ups that came due join the Queue before the alert, so the team hears about them too.
  try {
    const followUps = await queueDueFollowUps(db, workspace, now);
    if (followUps) {
      await logActivity(db, {
        workspaceId: workspace.id,
        runId: run.id,
        message: `${followUps} Sales ${followUps === 1 ? "follow up is" : "follow ups are"} due and waiting in the Queue.`,
        at: now,
      });
    }
  } catch (err) {
    console.error(`Sales follow ups failed for ${workspace.id}`, err);
  }

  await sendApprovalAlert(db, workspace, now);

  // Customer messages: read, answer, and send the answers for sources set to reply on their own.
  const inbox = await checkInbox(db, workspace);
  const inboxNote = describeInboxRun({ ...inbox, outOfActions: outOfActions ? null : inbox.outOfActions });

  const summary = [summarize(stats), outOfActions, inboxNote].filter(Boolean).join(" ").trim();
  const [finished] = await db.update(runs).set({ finishedAt: new Date(), summary, stats }).where(eq(runs.id, run.id)).returning();
  return finished ?? { ...run, summary, stats };
}

type DraftShared = {
  db: Db;
  workspace: Workspace;
  trust: Map<IntegrationId, Connection>;
  /** The launch's contacts minus anyone on the do not contact list. */
  reachable: Contact[];
  image: LatestImage | null;
  today: string;
  now: Date;
  runId: string | null;
  /** The launch's latest drafts in a few words each, so the next one does not repeat them. */
  recent: string[];
};

const RECENT = 8;

/** How the latest drafts of a launch open, newest last. */
async function recentDrafts(db: Db, launchId: string): Promise<string[]> {
  const rows = await db
    .select({ channel: actions.integrationId, payload: actions.payload })
    .from(actions)
    .where(eq(actions.launchId, launchId))
    .orderBy(desc(actions.createdAt))
    .limit(RECENT);
  return rows.reverse().map((r) => opening(r.channel, r.payload));
}

function opening(channel: IntegrationId, payload: ActionPayload): string {
  const text = payload.kind === "post" || payload.kind === "message" ? payload.text.replace(/\s+/g, " ").slice(0, 160) : describe(payload);
  return `${CATALOG[channel].name}: ${text}`;
}

/** Makes the Canva designs that are missing. A problem there never stops the drafts from going out. */
async function designs(db: Db, workspace: Workspace, opts: Parameters<typeof makeDesigns>[2]): Promise<void> {
  try {
    await makeDesigns(db, workspace, opts);
  } catch (err) {
    console.error(`Canva designs failed for ${workspace.id}`, err);
  }
}

/**
 * Claims one task, has Claude write it, and puts the result in the queue, or
 * approves it when that tool sends on its own. Returns null when another run
 * already took the task. A task that fails is released so it can be tried again.
 */
async function draftAndQueue(shared: DraftShared, launch: Launch, task: Task): Promise<{ count: number; auto: boolean; ids: string[] } | null> {
  const { db, workspace, now } = shared;
  const tz = workspace.timezone;
  const [claimed] = await db
    .update(tasks)
    .set({ status: "drafted" })
    .where(and(eq(tasks.id, task.id), eq(tasks.status, "planned")))
    .returning({ id: tasks.id });
  if (!claimed) return null;

  try {
    const asset = imageAsset(shared.image, task.channel, task.kind);
    const draft = await draftTask({
      workspace,
      launch,
      task,
      today: shared.today,
      contacts: shared.reachable,
      image: asset ? shared.image?.description || "an image you prepared" : undefined,
      recent: shared.recent,
    });
    const assets: ActionAsset[] = [...(draft.design ? [{ type: "design" as const, copy: draft.design }] : []), ...(asset ? [asset] : [])];
    const dueAt = zonedToInstant(task.dueDate, task.dueTime, tz);
    const scheduledFor = outsideQuietHours(dueAt < now ? now : dueAt, tz, workspace.quietStart, workspace.quietEnd);
    const auto = shared.trust.get(task.channel)?.trust === "auto" && !ALWAYS_ASK.includes(task.channel);

    const rows = [];
    for (const raw of draft.payloads) {
      const id = newId("acn");
      const payload = await finishPayload(db, raw, { workspace, launchId: launch.id, launchName: launch.name, link: launch.link, actionId: id, channel: task.channel });
      rows.push({
        id,
        workspaceId: workspace.id,
        launchId: launch.id,
        taskId: task.id,
        runId: shared.runId,
        integrationId: task.channel,
        kind: task.kind,
        payload,
        assets,
        status: auto ? ("approved" as const) : ("pending" as const),
        scheduledFor,
        createdAt: now,
        decidedAt: auto ? now : null,
      });
    }
    if (rows.length) await db.insert(actions).values(rows);
    if (rows[0]) shared.recent.push(opening(task.channel, rows[0].payload));
    return { count: rows.length, auto, ids: rows.map((r) => r.id) };
  } catch (err) {
    await db.update(tasks).set({ status: "planned" }).where(eq(tasks.id, task.id));
    throw err;
  }
}

/**
 * "Do it now" on the plan. Moves one task to now, has Claude write it straight
 * away, and sends it right away when that tool sends on its own.
 */
export async function draftTaskNow(
  db: Db,
  workspace: Workspace,
  launchId: string,
  taskId: string,
  now = new Date(),
): Promise<{ count: number; auto: boolean; sent: number; held: number }> {
  const tz = workspace.timezone;
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) throw new Error("That launch does not exist.");
  const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.launchId, launch.id))).limit(1);
  if (!task) throw new Error("That step does not exist.");
  if (task.status !== "planned") throw new Error("Claude already wrote this one. It is in the queue.");
  if (!toolAllowed(workspace, task.channel)) throw new LimitError(lockedToolMessage(task.channel));

  const today = localDate(now, tz);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const moved = { ...task, dueDate: today, dueTime: time, offsetDays: daysBetween(launch.launchDate, today) };
  await db.update(tasks).set({ dueDate: moved.dueDate, dueTime: moved.dueTime, offsetDays: moved.offsetDays }).where(eq(tasks.id, task.id));

  const blocked = new Set(
    (
      await db
        .select({ email: contacts.email })
        .from(contacts)
        .where(and(eq(contacts.workspaceId, workspace.id), eq(contacts.doNotContact, true)))
    ).map((r) => r.email.toLowerCase()),
  );
  const done = await draftAndQueue(
    {
      db,
      workspace,
      trust: await listConnections(db, workspace.id),
      reachable: launch.contacts.filter((c) => !blocked.has(c.email.toLowerCase())),
      image: await latestImage(db, launch.id),
      today,
      now,
      runId: null,
      recent: await recentDrafts(db, launch.id),
    },
    launch,
    moved,
  );
  if (!done) throw new Error("Claude is already writing this one.");
  await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, message: `Claude wrote "${task.title}" now, on request.`, at: now });
  await designs(db, workspace, { now, only: done.ids });

  let sent = 0;
  let held = 0;
  if (done.auto) {
    const result = await dispatchDue(db, workspace, { now });
    sent = result.sent;
    held = result.held;
  }
  return { count: done.count, auto: done.auto, sent, held };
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
  // Growth pushes whose four weeks are over get their next four weeks planned first.
  await renewGrowthPushes(db, workspace, now).catch((err) => console.error(`Growth push renewal failed for ${workspaceId}`, err));
  const run = await runAgent(db, workspace, { trigger: "schedule", now });
  return { summary: run.summary, sent: run.stats?.sent ?? 0 };
}

/** Stops starting new workspaces well before the scheduler route's 300 second limit. */
const TICK_BUDGET_MS = 240_000;

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Runs the agent for every workspace. Workspaces with a running launch go first,
 * and each group runs in a new random order every time, so when one run cannot
 * reach everyone it is never the same workspaces left waiting. No new workspace
 * starts once the time budget is spent, so the run ends cleanly instead of being
 * cut off mid send. One failing workspace does not stop the others.
 */
export async function tickAll(db: Db, now: Date = new Date(), budgetMs = TICK_BUDGET_MS) {
  const started = Date.now();
  const all = await listWorkspaces(db);
  const busy = new Set(
    (await db.selectDistinct({ id: launches.workspaceId }).from(launches).where(eq(launches.status, "active"))).map((r) => r.id),
  );
  const order = [...shuffled(all.filter((w) => busy.has(w.id))), ...shuffled(all.filter((w) => !busy.has(w.id)))];

  const results: Array<{ workspaceId: string; summary: string | null; sent: number; error?: string }> = [];
  for (const workspace of order) {
    try {
      results.push({ workspaceId: workspace.id, ...(await tick(db, workspace.id, now)) });
    } catch (err) {
      console.error(`Agent run failed for ${workspace.id}`, err);
      results.push({ workspaceId: workspace.id, summary: null, sent: 0, error: err instanceof Error ? err.message : String(err) });
    }
    if (Date.now() - started > budgetMs && results.length < order.length) {
      console.warn(`Agent run reached its time limit. ${order.length - results.length} workspaces wait for the next run.`);
      break;
    }
  }
  return results;
}

/** How often the scheduler is expected to run, for the status display. */
export const RUN_INTERVAL_MINUTES = 60;
