import { and, eq } from "drizzle-orm";
import { checkPayload } from "../checks";
import type { Db } from "../db";
import { actions, type Action, type Workspace } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import type { ActionPayload } from "../types";
import { canSendNow, runAction } from "./dispatch";

/** Approving and denying one draft. The website and Slack both use this, so they follow the same rules. */

export const ALREADY_HANDLED = "This item was already handled.";

/** What must be fixed before this draft can be approved. */
export function draftProblems(workspace: Workspace, action: Action, payload: ActionPayload = action.payload): string[] {
  const meta = CATALOG[action.integrationId];
  return checkPayload(payload, { limit: meta.limit, bannedWords: workspace.bannedWords, listingLimits: meta.listingLimits, tool: action.integrationId });
}

function holdNote(reason: "paused" | "quiet"): string {
  return reason === "paused" ? "Approved. The agent is paused, so it goes out when you resume." : "Approved. It goes out when quiet hours end.";
}

/** Approves a waiting draft, with the person's own changes if they made any, and sends it when its time has come. */
export async function approveDraft(
  db: Db,
  workspace: Workspace,
  userId: string,
  action: Action,
  payload: ActionPayload = action.payload,
): Promise<{ error: string } | { action: Action; note?: string }> {
  if (action.status !== "pending") return { error: ALREADY_HANDLED };
  const problems = draftProblems(workspace, action, payload);
  if (problems.length) return { error: problems.join(" ") };

  const [approved] = await db
    .update(actions)
    .set({ status: "approved", payload, decidedAt: new Date(), decidedBy: userId, edited: JSON.stringify(payload) !== JSON.stringify(action.payload) })
    .where(and(eq(actions.id, action.id), eq(actions.status, "pending")))
    .returning();
  if (!approved) return { error: ALREADY_HANDLED };

  if (approved.scheduledFor > new Date()) return { action: approved };
  const gate = canSendNow(workspace);
  if (!gate.ok) return { action: approved, note: holdNote(gate.reason) };
  return { action: (await runAction(db, workspace, approved.id)) ?? approved };
}

/** Stops a waiting draft from ever going out. Null when someone else decided first. */
export async function denyDraft(db: Db, action: Action, userId: string): Promise<Action | null> {
  const [denied] = await db
    .update(actions)
    .set({ status: "rejected", decidedAt: new Date(), decidedBy: userId })
    .where(and(eq(actions.id, action.id), eq(actions.status, "pending")))
    .returning();
  return denied ?? null;
}
