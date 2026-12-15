"use server";

import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ClaudeUnavailableError } from "@/lib/agent/claude";
import { canSendNow, dispatchDue, runAction } from "@/lib/agent/dispatch";
import { polishText, PolishError } from "@/lib/agent/polish";
import { rewriteDraft } from "@/lib/agent/rewrite";
import { runAgent } from "@/lib/agent/runner";
import { requireWorkspace } from "@/lib/auth/session";
import { checkPayload } from "@/lib/checks";
import { encryptJson } from "@/lib/crypto";
import { actions, connections, launches, runs, tasks } from "@/lib/db/schema";
import { createCanvaDesign, refreshCanva, type CanvaSecrets } from "@/lib/integrations/canva";
import { CATALOG, designSize } from "@/lib/integrations/catalog";
import { ToolError } from "@/lib/integrations/http";
import { parseEditedPayload } from "@/lib/payload";
import { getConnection, logActivity, readSecrets } from "@/lib/store";
import { formatDay, isDate, isTime, zonedToInstant } from "@/lib/time";
import type { ActionPayload } from "@/lib/types";
import type { Result } from "./types";

function refresh() {
  revalidatePath("/app", "layout");
}

async function ownAction(actionId: string) {
  const session = await requireWorkspace();
  const [action] = await session.db
    .select()
    .from(actions)
    .where(and(eq(actions.id, actionId), eq(actions.workspaceId, session.workspace.id)))
    .limit(1);
  if (!action) throw new Error("That item no longer exists.");
  return { ...session, action };
}

function holdNote(reason: "paused" | "quiet"): string {
  return reason === "paused" ? "Approved. The agent is paused, so it goes out when you resume." : "Approved. It goes out when quiet hours end.";
}

/** Manual runs closer together than this reuse the last result instead of starting again. */
const RUN_COOLDOWN_MS = 60_000;

export async function runAgentAction(): Promise<{ summary: string; waiting: number }> {
  const { db, workspace } = await requireWorkspace();
  const waitingNow = async () => {
    const [row] = await db
      .select({ n: count() })
      .from(actions)
      .where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "pending")));
    return row?.n ?? 0;
  };

  // Repeated clicks: hand back the last run rather than stacking new ones.
  const [recent] = await db
    .select()
    .from(runs)
    .where(and(eq(runs.workspaceId, workspace.id), eq(runs.trigger, "manual"), gte(runs.startedAt, new Date(Date.now() - RUN_COOLDOWN_MS))))
    .orderBy(desc(runs.startedAt))
    .limit(1);
  if (recent) {
    return {
      summary: recent.finishedAt ? (recent.summary ?? "Already up to date.") : "Claude is already drafting. Check the queue in a moment.",
      waiting: await waitingNow(),
    };
  }

  const run = await runAgent(db, workspace, { trigger: "manual" });
  const s = run.stats;
  // A manual run that did nothing is not worth a line in the history.
  if (s && s.drafted === 0 && s.sent === 0 && s.failed === 0) {
    await db.delete(runs).where(eq(runs.id, run.id));
  }
  refresh();
  const waiting = await waitingNow();
  if (!s || s.drafted > 0 || s.sent > 0 || s.failed > 0) return { summary: run.summary ?? "", waiting };

  // Nothing drafted: say plainly why, and when the next draft is coming.
  if (waiting > 0) return { summary: `No new drafts. ${waiting} ${waiting === 1 ? "draft is" : "drafts are"} already waiting for you.`, waiting };
  const [next] = await db
    .select({ title: tasks.title, dueDate: tasks.dueDate, channel: tasks.channel })
    .from(tasks)
    .innerJoin(launches, eq(tasks.launchId, launches.id))
    .where(and(eq(launches.workspaceId, workspace.id), eq(launches.status, "active"), eq(tasks.status, "planned")))
    .orderBy(tasks.dueDate, tasks.dueTime)
    .limit(1);
  if (!next) return { summary: "No drafts. You have no active launch with work left to do. Create a launch first.", waiting };
  return {
    summary: `No drafts yet. Claude drafts ${workspace.lookaheadHours} hours ahead, and the next task, "${next.title}" for ${CATALOG[next.channel].name}, is due ${formatDay(next.dueDate)}. Raise the lookahead in Settings to draft sooner.`,
    waiting,
  };
}

export async function approveAction(actionId: string, edited?: unknown): Promise<Result> {
  const { db, workspace, action, user } = await ownAction(actionId);
  if (action.status !== "pending") return { error: "This item was already handled." };

  let payload = action.payload;
  if (edited !== undefined) {
    const parsed = parseEditedPayload(edited);
    if (!parsed.ok) return { error: parsed.error };
    if (parsed.payload.kind !== action.payload.kind) return { error: "That edit does not match this item." };
    payload = parsed.payload;
    // Recipients are never changed from the browser.
    if (payload.kind === "email" && action.payload.kind === "email") payload = { ...payload, to: action.payload.to, toName: action.payload.toName };
    if (payload.kind === "event" && action.payload.kind === "event") payload = { ...payload, attendees: action.payload.attendees };
  }

  const meta = CATALOG[action.integrationId];
  const problems = checkPayload(payload, { limit: meta.limit, bannedWords: workspace.bannedWords, listingLimits: meta.listingLimits });
  if (problems.length) return { error: problems.join(" ") };

  await db
    .update(actions)
    .set({ status: "approved", payload, decidedAt: new Date(), decidedBy: user.id, edited: edited !== undefined && JSON.stringify(payload) !== JSON.stringify(action.payload) })
    .where(and(eq(actions.id, action.id), eq(actions.status, "pending")));

  let note: string | undefined;
  if (action.scheduledFor <= new Date()) {
    const gate = canSendNow(workspace);
    if (gate.ok) await runAction(db, workspace, action.id);
    else note = holdNote(gate.reason);
  }
  refresh();
  return { message: note };
}

export async function skipAction(actionId: string): Promise<void> {
  const { db, action, user } = await ownAction(actionId);
  await db
    .update(actions)
    .set({ status: "rejected", decidedAt: new Date(), decidedBy: user.id })
    .where(and(eq(actions.id, action.id), eq(actions.status, "pending")));
  refresh();
}

/** Approve or skip many items at once. Items that fail the checks are left for a person to fix. */
export async function bulkDecideAction(ids: string[], decision: "approve" | "skip"): Promise<Result> {
  const { db, workspace, user } = await requireWorkspace();
  if (!ids.length) return {};
  const rows = await db
    .select()
    .from(actions)
    .where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "pending"), inArray(actions.id, ids.slice(0, 500))));

  if (decision === "skip") {
    await db
      .update(actions)
      .set({ status: "rejected", decidedAt: new Date(), decidedBy: user.id })
      .where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "pending"), inArray(actions.id, rows.map((r) => r.id))));
    refresh();
    return { message: `Denied ${rows.length}. ${rows.length === 1 ? "It will not" : "They will not"} go out.` };
  }

  const ok: string[] = [];
  let blocked = 0;
  for (const r of rows) {
    const meta = CATALOG[r.integrationId];
    if (checkPayload(r.payload, { limit: meta.limit, bannedWords: workspace.bannedWords, listingLimits: meta.listingLimits }).length) blocked++;
    else ok.push(r.id);
  }
  if (ok.length) {
    await db
      .update(actions)
      .set({ status: "approved", decidedAt: new Date(), decidedBy: user.id })
      .where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "pending"), inArray(actions.id, ok)));
    await dispatchDue(db, workspace);
  }
  refresh();
  return {
    message: `Approved ${ok.length}.${blocked ? ` ${blocked} still need a fix, such as a placeholder to fill in.` : ""}`,
  };
}

/** Sends an approved item right away, or retries one that failed. */
export async function sendNowAction(actionId: string): Promise<Result> {
  const { db, workspace, action } = await ownAction(actionId);
  if (action.status !== "approved" && action.status !== "failed") return { error: "This item cannot be sent now." };
  const gate = canSendNow(workspace);
  if (!gate.ok) return { error: gate.reason === "paused" ? "The agent is paused. Resume it in Settings first." : "It is quiet hours. Change them in Settings to send now." };
  await db.update(actions).set({ status: "approved", scheduledFor: new Date(), error: null }).where(eq(actions.id, action.id));
  const result = await runAction(db, workspace, action.id);
  refresh();
  return result?.status === "failed" ? { error: result.error ?? "It failed again." } : {};
}

export async function rescheduleAction(actionId: string, date: string, time: string): Promise<Result> {
  const { db, workspace, action, user } = await ownAction(actionId);
  if (action.status !== "pending" && action.status !== "approved") return { error: "Only waiting or scheduled items can move." };
  if (!isDate(date) || !isTime(time)) return { error: "Pick a date and time." };
  const at = zonedToInstant(date, time, workspace.timezone);
  if (at.getTime() < Date.now() - 60_000) return { error: "Pick a time in the future." };
  await db.update(actions).set({ scheduledFor: at }).where(eq(actions.id, action.id));
  await logActivity(db, { workspaceId: workspace.id, launchId: action.launchId, userId: user.id, message: `${user.name} moved a ${CATALOG[action.integrationId].name} item to ${date} ${time}.` });
  refresh();
  return {};
}

/** Pulls an approved item back into the queue for another look. */
export async function unscheduleAction(actionId: string): Promise<Result> {
  const { db, action } = await ownAction(actionId);
  const res = await db
    .update(actions)
    .set({ status: "pending", decidedAt: null, decidedBy: null })
    .where(and(eq(actions.id, action.id), eq(actions.status, "approved")))
    .returning({ id: actions.id });
  if (!res.length) return { error: "It already went out or is going out now." };
  refresh();
  return {};
}

export async function rewriteAction(actionId: string, instruction: string): Promise<Result> {
  const { db, workspace, action } = await ownAction(actionId);
  if (action.status !== "pending") return { error: "Only drafts waiting for review can be rewritten." };
  if (instruction.trim().length < 2) return { error: "Say how to change it, like shorter or more casual." };
  const [launch] = await db.select().from(launches).where(eq(launches.id, action.launchId)).limit(1);
  const [task] = await db.select().from(tasks).where(eq(tasks.id, action.taskId)).limit(1);
  if (!launch || !task) return { error: "This item no longer has a launch." };
  try {
    const payload = await rewriteDraft(workspace, launch, task, action.payload, instruction);
    await db.update(actions).set({ payload }).where(and(eq(actions.id, action.id), eq(actions.status, "pending")));
  } catch (err) {
    if (err instanceof ClaudeUnavailableError) return { error: err.message };
    return { error: err instanceof Error ? err.message : String(err) };
  }
  refresh();
  return {};
}

/** Keeps the founder's words: Claude only fixes spacing, typos and punctuation, and trims to the tool's limit. */
export async function polishAction(actionId: string, edited?: unknown): Promise<Result & { payload?: ActionPayload }> {
  const { db, workspace, action } = await ownAction(actionId);
  if (action.status !== "pending") return { error: "Only drafts waiting for review can be polished." };
  let payload = action.payload;
  if (edited !== undefined) {
    const parsed = parseEditedPayload(edited);
    if (!parsed.ok) return { error: parsed.error };
    if (parsed.payload.kind !== action.payload.kind) return { error: "That edit does not match this item." };
    payload = parsed.payload;
    // Recipients are never changed from the browser.
    if (payload.kind === "email" && action.payload.kind === "email") payload = { ...payload, to: action.payload.to, toName: action.payload.toName };
  }
  if (payload.kind !== "post" && payload.kind !== "message" && payload.kind !== "email") return { error: "Polish works on posts, messages and emails." };
  try {
    const before = payload.kind === "email" ? payload.body : payload.text;
    const { text, changed } = await polishText({ workspaceId: workspace.id, text: before, limit: payload.kind === "email" ? null : CATALOG[action.integrationId].limit });
    const next: ActionPayload = payload.kind === "email" ? { ...payload, body: text } : { ...payload, text };
    await db.update(actions).set({ payload: next }).where(and(eq(actions.id, action.id), eq(actions.status, "pending")));
    refresh();
    return { message: changed ? "Polished. Your words stayed, only small fixes." : "Nothing to fix. It stays exactly as you wrote it.", payload: next };
  } catch (err) {
    if (err instanceof PolishError || err instanceof ClaudeUnavailableError) return { error: err.message };
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** Creates a Canva design at the right size for this item and attaches the edit link. */
export async function canvaDesignAction(actionId: string): Promise<Result & { url?: string }> {
  const { db, workspace, action } = await ownAction(actionId);
  const existing = action.assets.find((a) => a.type === "canva");
  if (existing) return { url: existing.url };

  const connection = await getConnection(db, workspace.id, "canva");
  let secrets = readSecrets<CanvaSecrets>(connection);
  if (!connection || !secrets) return { error: "Connect Canva on the Tools page first." };
  try {
    const fresh = await refreshCanva(secrets);
    if (fresh) {
      secrets = fresh;
      await db.update(connections).set({ secrets: encryptJson(fresh) }).where(eq(connections.id, connection.id));
    }
    const size = designSize(action.integrationId, action.kind);
    const [launch] = await db.select({ name: launches.name }).from(launches).where(eq(launches.id, action.launchId)).limit(1);
    const design = await createCanvaDesign(secrets.accessToken, {
      title: `${launch?.name ?? "Launch"}: ${CATALOG[action.integrationId].name} ${size.label}`,
      width: size.width,
      height: size.height,
    });
    await db
      .update(actions)
      .set({ assets: [...action.assets, { type: "canva", id: design.id, url: design.editUrl, label: size.label }] })
      .where(eq(actions.id, action.id));
    refresh();
    return { url: design.editUrl };
  } catch (err) {
    return { error: err instanceof ToolError ? err.message : err instanceof Error ? err.message : String(err) };
  }
}
