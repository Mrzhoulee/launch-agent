import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { alertFirstLaunch } from "../owner-alerts";
import { rewardFirstLaunch } from "../referrals";
import type { Db } from "../db";
import { launches, tasks, type Launch, type Task, type Workspace } from "../db/schema";
import { CATALOG, isChannel } from "../integrations/catalog";
import { newId, secretToken } from "../ids";
import { toolsForPlan } from "../integrations/readiness";
import { listConnections, logActivity } from "../store";
import { addDays, daysBetween, isDate, isTime, localDate } from "../time";
import type { ActionKind, ChecklistItem, Contact, IntegrationId, LaunchType, ProductBrief } from "../types";
import { buildPlan } from "./planner";
import { analyzeProduct } from "./product";
import { defaultChecklist } from "./templates";
import { claudeProblem, hasClaude, templatesAllowed } from "../config";
import { PageError } from "../page-reader";
import { ClaudeUnavailableError } from "./claude";
import { allowedTools, LimitError, lockedToolMessage, toolAllowed } from "../billing/usage";
import { GROWTH_DAYS } from "../launch-types";

export type NewLaunch = {
  name: string;
  type: LaunchType;
  product: string;
  audience: string;
  goal: string;
  goalTarget: number | null;
  voice: string;
  link: string;
  launchDate: string;
  channels: IntegrationId[];
  contacts: Contact[];
};

export class LaunchError extends Error {}

export async function createLaunch(
  db: Db,
  workspace: Workspace,
  input: NewLaunch,
  opts: { now?: Date; userId?: string | null; plan?: boolean | "later"; brief?: ProductBrief | null } = {},
): Promise<Launch> {
  const now = opts.now ?? new Date();
  // Free has 8 tools. Tools outside the plan are dropped, and a launch with none left is refused.
  const picked = input.channels.filter(isChannel);
  const channels = allowedTools(workspace, picked);
  if (picked.length > 0 && channels.length === 0) throw new LimitError(lockedToolMessage(picked[0]!));
  // On the live site Claude reads, sums up and plans every launch. Without it, nothing is saved.
  if (opts.plan !== false && !hasClaude() && !templatesAllowed()) {
    throw new ClaudeUnavailableError(claudeProblem() ?? undefined);
  }
  const launch: Launch = {
    id: newId("lch"),
    workspaceId: workspace.id,
    ...input,
    channels,
    checklist: defaultChecklist(input.type, () => newId("chk")),
    prepKit: null,
    productBrief: opts.brief ?? null,
    planSummary: null,
    salesSearches: null,
    salesTarget: null,
    salesPitch: null,
    status: "active",
    plannedBy: null,
    feedToken: secretToken(),
    recapToken: null,
    shareToken: null,
    createdAt: now,
  };
  await db.insert(launches).values(launch);
  await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId: opts.userId, message: `Created ${launch.name}.`, at: now });
  if (opts.plan === false) {
    await rewardInviter(db, workspace.id, now);
    return launch;
  }
  // The caller runs planInBackground once the page has moved on.
  if (opts.plan === "later") return launch;
  try {
    return await readAndPlan(db, workspace, launch, opts.userId, now);
  } catch (err) {
    await db.delete(launches).where(eq(launches.id, launch.id));
    throw err;
  }
}

async function readAndPlan(db: Db, workspace: Workspace, launch: Launch, userId: string | null | undefined, now: Date): Promise<Launch> {
  // Claude reads the product page first, so the plan is built from what the product really is.
  // The setup screens already read it, so their brief is kept instead of reading the page twice.
  let ready = launch;
  if (!launch.productBrief && launch.link) {
    try {
      const brief = await analyzeProduct(launch);
      await db.update(launches).set({ productBrief: brief }).where(eq(launches.id, launch.id));
      ready = { ...launch, productBrief: brief };
    } catch (err) {
      // Claude itself failing stops the launch. A page that cannot be read does not: Claude plans from the details.
      if (!(err instanceof PageError)) throw err;
      await logActivity(db, {
        workspaceId: workspace.id,
        launchId: launch.id,
        level: "warning",
        message: `Could not read the product page: ${err.message} Claude planned from the details you typed.`,
        at: now,
      });
    }
  }
  const planned = await planLaunch(db, workspace, ready, now);
  await alertFirstLaunch(db, workspace, planned, userId);
  return planned;
}

/** Plans a launch made with plan "later". Never throws: a failure is kept on the launch, and its page offers to try again. */
export async function planInBackground(db: Db, workspace: Workspace, launch: Launch, userId?: string | null): Promise<void> {
  try {
    await readAndPlan(db, workspace, launch, userId, launch.createdAt);
  } catch (err) {
    console.error(`Planning failed for ${launch.id}`, err);
    await logActivity(db, {
      workspaceId: workspace.id,
      launchId: launch.id,
      level: "error",
      message: `The plan could not be built: ${err instanceof Error ? err.message : String(err)}`,
    }).catch(() => undefined);
  }
}

/** Longer than the server lets one request run, so a plan still missing after this was cut off. */
const PLANNING_MS = 6 * 60_000;

/** Whether Claude is still writing the plan, could not, or it is there. */
export function planState(launch: Pick<Launch, "plannedBy" | "createdAt">, steps: number, failed: boolean, now = new Date()): "ready" | "building" | "failed" {
  if (launch.plannedBy || steps > 0) return "ready";
  return failed || now.getTime() - launch.createdAt.getTime() > PLANNING_MS ? "failed" : "building";
}

/**
 * Builds the plan for a launch. Replanning replaces tasks that have not been
 * drafted yet and keeps drafted work and anything a person added by hand.
 */
export async function planLaunch(db: Db, workspace: Workspace, launch: Launch, now = new Date()): Promise<Launch> {
  const today = localDate(now, workspace.timezone);
  const tools = toolsForPlan(workspace, await listConnections(db, workspace.id), launch.channels);
  const before = await db
    .select({ title: tasks.title, dueDate: tasks.dueDate, channel: tasks.channel, createdBy: tasks.createdBy, status: tasks.status })
    .from(tasks)
    .where(eq(tasks.launchId, launch.id))
    .orderBy(asc(tasks.dueDate));
  const keep = before.filter((t) => t.status !== "planned" || t.createdBy);
  const plan = await buildPlan(launch, today, tools, keep);

  const kept = new Set(keep.map((t) => `${t.dueDate}|${t.channel}|${t.title.toLowerCase()}`));

  await db.delete(tasks).where(and(eq(tasks.launchId, launch.id), eq(tasks.status, "planned"), isNull(tasks.createdBy)));
  const fresh = plan.tasks.filter((t) => !kept.has(`${t.dueDate}|${t.channel}|${t.title.toLowerCase()}`));
  if (fresh.length > 0) {
    await db.insert(tasks).values(
      fresh.map((t) => ({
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
        createdBy: null,
        createdAt: now,
      })),
    );
  }
  // Prep to-dos: replace the ones the last plan made that nobody has done, keep everything else.
  const keptPrep = launch.checklist.filter((i) => i.done || !i.planned);
  const known = new Set(keptPrep.map((i) => i.label.trim().toLowerCase()));
  const prep: ChecklistItem[] = plan.prep
    .filter((p) => !known.has(p.label.toLowerCase()))
    .map((p) => ({ id: newId("chk"), label: p.label, done: false, area: p.area, due: p.due, why: p.why, planned: true }));
  const checklist = prep.length ? [...keptPrep, ...prep] : launch.checklist;

  const [updated] = await db
    .update(launches)
    .set({ plannedBy: plan.by, planSummary: plan.phases, checklist })
    .where(eq(launches.id, launch.id))
    .returning();
  await logActivity(db, {
    workspaceId: workspace.id,
    launchId: launch.id,
    level: plan.tasks.length === 0 || plan.note ? "warning" : "info",
    message:
      plan.tasks.length === 0
        ? "No tasks fit before the launch date with the tools you picked. Add tools or move the date."
        : plan.note
          ? `Planned ${plan.tasks.length} tasks from the starter playbook, because Claude could not plan it: ${plan.note}`
          : `Planned ${plan.tasks.length} tasks ${plan.by === "claude" ? "with Claude" : "from the starter playbook"}.`,
    at: now,
  });
  if (tools.left.length) {
    await logActivity(db, {
      workspaceId: workspace.id,
      launchId: launch.id,
      message: `Left out ${nameList(tools.left)}, because ${tools.left.length === 1 ? "it is" : "they are"} not connected. Connect ${tools.left.length === 1 ? "it" : "them"} on the Tools page, then press Rebuild plan.`,
      at: now,
    });
  }
  await rewardInviter(db, workspace.id, now);
  return updated ?? launch;
}

function nameList(ids: IntegrationId[]): string {
  const names = ids.map((id) => CATALOG[id].name);
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * A growth push plans four weeks at a time. When those weeks are over, Claude plans the
 * next four from today, and the drafts wait for approval as usual. The start date moves
 * before planning, so each push renews once even if two scheduled runs overlap.
 */
export async function renewGrowthPushes(db: Db, workspace: Workspace, now = new Date()): Promise<number> {
  const today = localDate(now, workspace.timezone);
  const pushes = await db
    .select()
    .from(launches)
    .where(and(eq(launches.workspaceId, workspace.id), eq(launches.type, "growth"), eq(launches.status, "active")));
  let renewed = 0;
  for (const launch of pushes) {
    if (addDays(launch.launchDate, GROWTH_DAYS) > today) continue;
    const [claimed] = await db
      .update(launches)
      .set({ launchDate: today })
      .where(and(eq(launches.id, launch.id), eq(launches.launchDate, launch.launchDate)))
      .returning();
    if (!claimed) continue;
    try {
      await planLaunch(db, workspace, claimed, now);
      await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, message: "Four weeks done. Claude planned the next four weeks of the growth push.", at: now });
      renewed++;
    } catch (err) {
      await logActivity(db, {
        workspaceId: workspace.id,
        launchId: launch.id,
        level: "warning",
        message: `Could not plan the next four weeks of the growth push: ${err instanceof Error ? err.message : String(err)} Press Rebuild plan on the launch to try again.`,
        at: now,
      });
    }
  }
  return renewed;
}

/** Moves the launch date. Every task not drafted yet moves with it, keeping its distance to launch day. */
export async function moveLaunchDate(db: Db, workspace: Workspace, launch: Launch, newDate: string, userId?: string): Promise<{ moved: number }> {
  if (!isDate(newDate)) throw new LaunchError("Pick a valid date.");
  if (newDate < localDate(new Date(), workspace.timezone)) throw new LaunchError("The new date has already passed.");
  const shift = daysBetween(launch.launchDate, newDate);
  if (shift === 0) return { moved: 0 };

  const planned = await db.select().from(tasks).where(and(eq(tasks.launchId, launch.id), eq(tasks.status, "planned")));
  for (const t of planned) {
    await db.update(tasks).set({ dueDate: addDays(t.dueDate, shift) }).where(eq(tasks.id, t.id));
  }
  await db.update(launches).set({ launchDate: newDate }).where(eq(launches.id, launch.id));
  await logActivity(db, {
    workspaceId: workspace.id,
    launchId: launch.id,
    userId,
    message: `Moved the launch ${shift > 0 ? "later" : "earlier"} by ${Math.abs(shift)} ${Math.abs(shift) === 1 ? "day" : "days"}. ${planned.length} planned tasks moved with it.`,
  });
  return { moved: planned.length };
}

/** Copies a launch to a new date, keeping every task's distance to launch day. */
export async function duplicateLaunch(db: Db, workspace: Workspace, source: Launch, opts: { name: string; launchDate: string; userId?: string }): Promise<Launch> {
  if (!isDate(opts.launchDate)) throw new LaunchError("Pick a valid date.");
  const today = localDate(new Date(), workspace.timezone);
  const copy = await createLaunch(
    db,
    workspace,
    {
      name: opts.name,
      type: source.type,
      product: source.product,
      audience: source.audience,
      goal: source.goal,
      goalTarget: source.goalTarget,
      voice: source.voice,
      link: source.link,
      launchDate: opts.launchDate,
      channels: source.channels,
      contacts: source.contacts,
    },
    { userId: opts.userId, plan: false },
  );
  const original = await db.select().from(tasks).where(eq(tasks.launchId, source.id));
  const rows = original
    .filter((t) => t.status !== "skipped" && toolAllowed(workspace, t.channel))
    .map((t) => ({ ...t, id: newId("tsk"), launchId: copy.id, dueDate: addDays(opts.launchDate, t.offsetDays), status: "planned" as const, createdAt: new Date() }))
    .filter((t) => t.dueDate >= today);
  if (rows.length) await db.insert(tasks).values(rows);
  await db
    .update(launches)
    .set({
      checklist: source.checklist.map((i) => ({
        id: newId("chk"),
        label: i.label,
        done: false,
        ...(i.area ? { area: i.area } : {}),
        ...(i.why ? { why: i.why } : {}),
        ...(i.planned ? { planned: true } : {}),
        ...(i.due ? { due: addDays(i.due, daysBetween(source.launchDate, opts.launchDate)) } : {}),
      })),
      planSummary: source.planSummary,
      plannedBy: source.plannedBy,
      productBrief: source.productBrief,
      // The copy keeps the prep kit, with every asset back to not ready.
      prepKit: source.prepKit ? { ...source.prepKit, assets: source.prepKit.assets.map((a) => ({ ...a, id: newId("ast"), done: false })) } : null,
    })
    .where(eq(launches.id, copy.id));
  await logActivity(db, { workspaceId: workspace.id, launchId: copy.id, userId: opts.userId, message: `Copied from ${source.name} with ${rows.length} tasks.` });
  return { ...copy, plannedBy: source.plannedBy };
}

// Tasks

export type TaskInput = { date: string; time: string; channel: IntegrationId; kind: ActionKind; title: string; brief: string };

function validateTask(launch: Launch, input: TaskInput): string | null {
  if (!isDate(input.date)) return "Pick a date.";
  if (!isTime(input.time)) return "Pick a time.";
  if (!launch.channels.includes(input.channel)) return "Add that tool to the launch first.";
  if (!CATALOG[input.channel].kinds.includes(input.kind)) return `${CATALOG[input.channel].name} cannot do that kind of task.`;
  if (!input.title.trim()) return "Give the task a title.";
  if (!input.brief.trim()) return "Say what this piece should say.";
  return null;
}

export async function addTask(db: Db, workspace: Workspace, launch: Launch, input: TaskInput, userId?: string): Promise<Task> {
  const problem = validateTask(launch, input);
  if (problem) throw new LaunchError(problem);
  if (input.date < localDate(new Date(), workspace.timezone)) throw new LaunchError("That date has already passed.");
  const task: Task = {
    id: newId("tsk"),
    launchId: launch.id,
    offsetDays: daysBetween(launch.launchDate, input.date),
    dueDate: input.date,
    dueTime: input.time,
    channel: input.channel,
    kind: input.kind,
    title: input.title.trim().slice(0, 120),
    brief: input.brief.trim().slice(0, 1000),
    status: "planned",
    createdBy: userId ?? "user",
    createdAt: new Date(),
  };
  await db.insert(tasks).values(task);
  await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId, message: `Added "${task.title}" for ${CATALOG[task.channel].name}.` });
  return task;
}

export async function updateTask(
  db: Db,
  workspace: Workspace,
  launch: Launch,
  taskId: string,
  input: Partial<Pick<TaskInput, "date" | "time" | "title" | "brief">>,
  userId?: string,
): Promise<void> {
  const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.launchId, launch.id))).limit(1);
  if (!task) throw new LaunchError("That task does not exist.");
  if (task.status !== "planned") throw new LaunchError("This task is already drafted. Edit the draft in the queue instead.");
  const next = {
    date: input.date ?? task.dueDate,
    time: input.time ?? task.dueTime,
    channel: task.channel,
    kind: task.kind,
    title: input.title ?? task.title,
    brief: input.brief ?? task.brief,
  };
  const problem = validateTask(launch, next);
  if (problem) throw new LaunchError(problem);
  await db
    .update(tasks)
    .set({
      dueDate: next.date,
      dueTime: next.time,
      offsetDays: daysBetween(launch.launchDate, next.date),
      title: next.title.trim().slice(0, 120),
      brief: next.brief.trim().slice(0, 1000),
    })
    .where(eq(tasks.id, task.id));
  await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId, message: `Edited "${next.title}".` });
}

export async function removeTasks(db: Db, workspace: Workspace, launch: Launch, taskIds: string[], userId?: string): Promise<number> {
  if (taskIds.length === 0) return 0;
  const removed = await db
    .update(tasks)
    .set({ status: "skipped" })
    .where(and(eq(tasks.launchId, launch.id), inArray(tasks.id, taskIds), eq(tasks.status, "planned")))
    .returning({ title: tasks.title });
  if (removed.length) {
    await logActivity(db, {
      workspaceId: workspace.id,
      launchId: launch.id,
      userId,
      message: removed.length === 1 ? `Removed "${removed[0]!.title}" from the plan.` : `Removed ${removed.length} tasks from the plan.`,
    });
  }
  return removed.length;
}

// Readiness checklist

export async function updateChecklist(
  db: Db,
  workspace: Workspace,
  launch: Launch,
  change: { add?: string; toggle?: string; remove?: string; done?: boolean; setDue?: { id: string; date: string }; setHow?: { id: string; how: string } },
  user?: { id: string; name: string },
): Promise<ChecklistItem[]> {
  let list = [...launch.checklist];
  if (change.add?.trim()) list.push({ id: newId("chk"), label: change.add.trim().slice(0, 160), done: false });
  if (change.toggle) {
    list = list.map((i) =>
      i.id === change.toggle
        ? (change.done ?? !i.done)
          ? { ...i, done: true, doneAt: Date.now(), doneBy: user?.name }
          : { ...i, done: false, doneAt: undefined, doneBy: undefined }
        : i,
    );
  }
  if (change.remove) list = list.filter((i) => i.id !== change.remove);
  if (change.setDue) {
    const { id, date } = change.setDue;
    if (!isDate(date)) throw new LaunchError("Pick a valid date.");
    list = list.map((i) => (i.id === id ? { ...i, due: date } : i));
  }
  if (change.setHow) {
    const { id, how } = change.setHow;
    list = list.map((i) => (i.id === id ? { ...i, how } : i));
  }
  await db.update(launches).set({ checklist: list }).where(and(eq(launches.id, launch.id), eq(launches.workspaceId, workspace.id)));
  return list;
}

export function checklistProgress(list: ChecklistItem[]): { done: number; total: number } {
  return { done: list.filter((i) => i.done).length, total: list.length };
}

/** A first launch by an invited workspace rewards whoever invited it. Never blocks the launch. */
async function rewardInviter(db: Db, workspaceId: string, now: Date): Promise<void> {
  try {
    await rewardFirstLaunch(db, workspaceId, now);
  } catch (err) {
    console.error("Invite reward failed", err);
  }
}
