import { and, eq, lte } from "drizzle-orm";
import type { Db } from "../db";
import { actions, launches, type Action, type Workspace } from "../db/schema";
import { CATALOG, KIND_LABEL } from "../integrations/catalog";
import { executeAction, forwardToAutomation } from "../integrations/execute";
import { logActivity } from "../store";
import { lockedToolMessage, toolAllowed } from "../billing/usage";
import { isQuietHour, localHour } from "../time";
import type { ActionPayload } from "../types";

/** Nothing goes out while the workspace is paused or inside its quiet hours. */
export function canSendNow(workspace: Workspace, now: Date = new Date()): { ok: true } | { ok: false; reason: "paused" | "quiet" } {
  if (workspace.paused) return { ok: false, reason: "paused" };
  if (isQuietHour(localHour(now, workspace.timezone), workspace.quietStart, workspace.quietEnd)) return { ok: false, reason: "quiet" };
  return { ok: true };
}

/** Executes one approved action. Safe to call twice: only one caller can claim it. */
export async function runAction(
  db: Db,
  workspace: Workspace,
  actionId: string,
  opts: { runId?: string | null; now?: Date } = {},
): Promise<Action | undefined> {
  const now = opts.now ?? new Date();
  const [claimed] = await db
    .update(actions)
    .set({ status: "executing" })
    .where(and(eq(actions.id, actionId), eq(actions.workspaceId, workspace.id), eq(actions.status, "approved")))
    .returning();
  if (!claimed) return undefined;

  const meta = CATALOG[claimed.integrationId];
  try {
    if (!toolAllowed(workspace, claimed.integrationId)) throw new Error(lockedToolMessage(claimed.integrationId));
    const result = await executeAction(db, workspace, claimed);
    const [done] = await db
      .update(actions)
      .set({ status: "executed", result, error: null, executedAt: now })
      .where(eq(actions.id, claimed.id))
      .returning();
    await logActivity(db, {
      workspaceId: workspace.id,
      launchId: claimed.launchId,
      runId: opts.runId,
      level: "success",
      message: `${result.simulated ? "Simulated" : result.handoffUrl ? "Ready to publish" : "Done"}: ${meta.name} ${KIND_LABEL[claimed.kind].toLowerCase()}, ${describe(claimed.payload)}`,
      at: now,
    });

    if (!result.simulated && toolAllowed(workspace, "automation")) {
      const [launch] = await db.select({ name: launches.name }).from(launches).where(eq(launches.id, claimed.launchId)).limit(1);
      const problem = await forwardToAutomation(db, workspace, claimed, result, { launchName: launch?.name ?? "" });
      if (problem) {
        await logActivity(db, {
          workspaceId: workspace.id,
          launchId: claimed.launchId,
          level: "warning",
          message: `Could not forward to your automation webhook: ${problem}`,
          at: now,
        });
      }
    }
    return done;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const [failed] = await db.update(actions).set({ status: "failed", error: message }).where(eq(actions.id, claimed.id)).returning();
    await logActivity(db, {
      workspaceId: workspace.id,
      launchId: claimed.launchId,
      runId: opts.runId,
      level: "error",
      message: `${meta.name} failed: ${message}`,
      at: now,
    });
    return failed;
  }
}

/** Executes every approved action whose time has come, unless the workspace is paused or in quiet hours. Paused and archived launches send nothing. */
export async function dispatchDue(
  db: Db,
  workspace: Workspace,
  opts: { now?: Date; runId?: string | null } = {},
): Promise<{ sent: number; failed: number; held: number }> {
  const now = opts.now ?? new Date();
  const due = await db
    .select({ id: actions.id })
    .from(actions)
    .innerJoin(launches, eq(actions.launchId, launches.id))
    .where(
      and(
        eq(actions.workspaceId, workspace.id),
        eq(actions.status, "approved"),
        lte(actions.scheduledFor, now),
        eq(launches.status, "active"),
      ),
    );
  if (!canSendNow(workspace, now).ok) return { sent: 0, failed: 0, held: due.length };

  let sent = 0;
  let failed = 0;
  for (const { id } of due) {
    const result = await runAction(db, workspace, id, { runId: opts.runId, now });
    if (result?.status === "executed") sent++;
    else if (result?.status === "failed") failed++;
  }
  return { sent, failed, held: 0 };
}

/** Short human description of a payload, for logs. */
export function describe(payload: ActionPayload): string {
  const quote = (s: string) => `"${s.length > 60 ? s.slice(0, 57).trimEnd() + "..." : s}"`;
  switch (payload.kind) {
    case "post":
    case "message":
      return quote(payload.text.split("\n")[0] ?? "");
    case "email":
      return payload.to ? `${quote(payload.subject)} to ${payload.toName || payload.to}` : quote(payload.subject);
    case "event":
      return `${quote(payload.title)} on ${payload.date} at ${payload.time}`;
    case "clip":
      return quote(payload.hook);
    case "listing":
    case "article":
      return quote(payload.title);
    case "newsletter":
      return quote(payload.subject);
  }
}
