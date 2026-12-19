"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ClaudeBusyError, ClaudeUnavailableError } from "@/lib/agent/claude";
import { PolishError } from "@/lib/agent/polish";
import { requireWorkspace } from "@/lib/auth/session";
import { LimitError } from "@/lib/billing/usage";
import { claudeProblem, hasClaude } from "@/lib/config";
import { launches } from "@/lib/db/schema";
import {
  createProspect,
  deleteProspect,
  getProspect,
  markFollowUpSent,
  markSent,
  polishProspect,
  rewriteProspect,
  saveDraft,
  savePitch,
  SalesError,
  sendFirstEmail,
  sendFollowUpEmail,
  setStage,
  strengthenProspect,
  type NewProspect,
} from "@/lib/sales";
import { suggestSearches } from "@/lib/sales/finder";
import { findPeopleFor } from "@/lib/sales/people";
import type { Result } from "./types";

type Draft = { subject: string; message: string; followUps: string[] };

function refresh() {
  revalidatePath("/app", "layout");
}

function reason(err: unknown): string {
  if (err instanceof SalesError || err instanceof PolishError || err instanceof LimitError || err instanceof ClaudeUnavailableError || err instanceof ClaudeBusyError) {
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

function claudeOff(): string | null {
  return hasClaude() ? null : (claudeProblem() ?? "Claude is not switched on right now.");
}

async function own(id: string) {
  const session = await requireWorkspace();
  const p = await getProspect(session.db, session.workspace.id, id);
  return { ...session, p };
}

export async function addProspectAction(input: NewProspect): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const off = claudeOff();
    if (off) return { error: off };
    const p = await createProspect(db, workspace, input);
    refresh();
    return {
      message:
        p.research.fit === "weak"
          ? "Written, but Claude thinks they are a weak fit. Read why before you send it."
          : "Written. Check the message below, then send it.",
    };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function rewriteProspectAction(id: string): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const off = claudeOff();
    if (off) return { error: off };
    await rewriteProspect(db, workspace, p);
    refresh();
    return { message: "Written again from their page and your notes." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function strengthenProspectAction(id: string, draft: { subject: string; message: string }): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const off = claudeOff();
    if (off) return { error: off };
    const changed = await strengthenProspect(db, workspace, p, draft);
    refresh();
    return { message: changed ? "Fixed the weak spots. Read it once more before sending." : "It already passes every check." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function saveProspectAction(id: string, draft: Draft): Promise<Result> {
  try {
    const { db, p } = await own(id);
    await saveDraft(db, p, draft);
    refresh();
    return { message: "Saved." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function sendProspectEmailAction(id: string, draft: Draft): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    await saveDraft(db, p, draft);
    await sendFirstEmail(db, workspace, await getProspect(db, workspace.id, id));
    refresh();
    return { message: "Sent from your Gmail. Follow up 1 is due in 3 days unless they reply first." };
  } catch (err) {
    refresh();
    return { error: reason(err) };
  }
}

export async function markProspectSentAction(id: string, draft: Draft): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    await saveDraft(db, p, draft);
    await markSent(db, await getProspect(db, workspace.id, id));
    refresh();
    return { message: "Marked as sent. Follow up 1 is due in 3 days unless they reply first." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function sendFollowUpAction(id: string, text: string): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const result = await sendFollowUpEmail(db, workspace, p, text);
    refresh();
    return { message: result === "replied" ? "They already replied, so nothing was sent. They moved to Talking." : "Follow up sent from your Gmail." };
  } catch (err) {
    refresh();
    return { error: reason(err) };
  }
}

export async function markFollowUpSentAction(id: string, text: string): Promise<Result> {
  try {
    const { db, p } = await own(id);
    await markFollowUpSent(db, p, text);
    refresh();
    return { message: "Marked as sent." };
  } catch (err) {
    return { error: reason(err) };
  }
}

const STAGE_MOVES = ["replied", "call", "won", "lost", "reopen"] as const;

export async function setProspectStageAction(id: string, stage: string): Promise<Result> {
  try {
    if (!(STAGE_MOVES as readonly string[]).includes(stage)) return { error: "Pick where the conversation stands." };
    const { db, p } = await own(id);
    await setStage(db, p, stage as (typeof STAGE_MOVES)[number]);
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function deleteProspectAction(id: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    await deleteProspect(db, workspace.id, id);
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function suggestSearchesAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const off = claudeOff();
    if (off) return { error: off };
    const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
    if (!launch) return { error: "Pick one of your products first." };
    const searches = await suggestSearches(workspace, launch);
    if (searches.length === 0) return { error: "Claude did not find good searches this time. Try again." };
    await db.update(launches).set({ salesSearches: searches }).where(eq(launches.id, launch.id));
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

/** Find people for me: Claude searches the web for people who just posted about the problem and adds the best to To send. */
export async function findPeopleAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const off = claudeOff();
    if (off) return { error: off };
    const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
    if (!launch) return { error: "Pick one of your products first." };
    const { added, failed } = await findPeopleFor(db, workspace, launch);
    refresh();
    return {
      message: `Added ${added.length} ${added.length === 1 ? "person" : "people"} to To send: ${added.map((p) => p.name).join(", ")}. Check each message before you send it.${failed ? ` ${failed} more could not be written.` : ""}`,
    };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function savePitchAction(launchId: string, pitch: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const saved = await savePitch(db, workspace.id, launchId, pitch);
    refresh();
    return { message: saved ? "Saved. New messages for this product start from your pitch." : "Pitch removed. Claude writes the whole first message again." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function polishProspectAction(id: string, draft: { subject: string; message: string }): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const off = claudeOff();
    if (off) return { error: off };
    const changed = await polishProspect(db, workspace, p, draft);
    refresh();
    return { message: changed ? "Polished. Your words stayed, only small fixes." : "Nothing to fix. It stays exactly as you wrote it." };
  } catch (err) {
    return { error: reason(err) };
  }
}
