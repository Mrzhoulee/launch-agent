"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/auth/session";
import { LimitError } from "@/lib/billing/usage";
import { inboxMessages, inboxSources } from "@/lib/db/schema";
import { addPastedMessage, checkInbox, describeInboxRun, draftReply, InboxError, LIVE_SOURCES, sendInboxReply, setAutoReply, type LiveSource } from "@/lib/inbox";
import { hasClaude } from "@/lib/config";
import type { Result } from "./types";

function refresh() {
  revalidatePath("/app", "layout");
}

function reason(err: unknown): string {
  if (err instanceof InboxError || err instanceof LimitError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

async function ownMessage(id: string) {
  const session = await requireWorkspace();
  const [msg] = await session.db
    .select()
    .from(inboxMessages)
    .where(and(eq(inboxMessages.id, id), eq(inboxMessages.workspaceId, session.workspace.id)))
    .limit(1);
  if (!msg) throw new InboxError("That message no longer exists.");
  return { ...session, msg };
}

/** Checks every connected source now. Repeated clicks within a minute reuse the last check. */
export async function checkInboxAction(): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const rows = await db.select({ at: inboxSources.lastCheckedAt }).from(inboxSources).where(eq(inboxSources.workspaceId, workspace.id));
    const last = Math.max(0, ...rows.map((r) => r.at?.getTime() ?? 0));
    if (Date.now() - last < 60_000) return { message: "Checked less than a minute ago. Nothing new since then." };
    const run = await checkInbox(db, workspace);
    refresh();
    return { message: describeInboxRun(run) || "Checked. No new messages." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function sendReplyAction(id: string, text: string): Promise<Result> {
  try {
    const { db, workspace, user, msg } = await ownMessage(id);
    const note = await sendInboxReply(db, workspace, msg.id, text, user.id);
    refresh();
    return { message: note };
  } catch (err) {
    refresh();
    return { error: reason(err) };
  }
}

/** Deny: no reply goes out. */
export async function dismissMessageAction(id: string): Promise<Result> {
  try {
    const { db, msg } = await ownMessage(id);
    await db.update(inboxMessages).set({ status: "skipped", reason: "Dismissed." }).where(and(eq(inboxMessages.id, msg.id), inArray(inboxMessages.status, ["new", "drafted", "needs_you", "failed"])));
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

/** For pasted messages: the person sent the reply themselves. */
export async function markSentAction(id: string, text: string): Promise<Result> {
  try {
    const { db, user, msg } = await ownMessage(id);
    await db.update(inboxMessages).set({ status: "replied", reply: text.trim(), repliedAt: new Date(), repliedBy: user.id }).where(eq(inboxMessages.id, msg.id));
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function redraftAction(id: string): Promise<Result> {
  try {
    const { db, workspace, msg } = await ownMessage(id);
    if (!hasClaude()) return { error: "Claude is not switched on. Add ANTHROPIC_API_KEY to the server." };
    if (msg.status === "replied") return { error: "This one was already answered." };
    await draftReply(db, workspace, msg);
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

/** A DM or comment from a place Claude cannot read yet. Claude writes the reply to copy. */
export async function pasteMessageAction(input: { platform: string; from: string; text: string }): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    if (input.text.trim().length < 2) return { error: "Paste the message first." };
    const msg = await addPastedMessage(db, workspace.id, { platform: input.platform, from: input.from.slice(0, 120), text: input.text.slice(0, 6000) });
    if (hasClaude()) await draftReply(db, workspace, msg);
    else await db.update(inboxMessages).set({ status: "needs_you", reason: "Claude is not switched on, so write this reply yourself." }).where(eq(inboxMessages.id, msg.id));
    refresh();
    return {};
  } catch (err) {
    refresh();
    return { error: reason(err) };
  }
}

export async function setAutoReplyAction(source: string, on: boolean): Promise<Result> {
  const { db, workspace, role } = await requireWorkspace();
  if (role !== "owner") return { error: "Only workspace owners can let Claude reply on its own." };
  if (!(LIVE_SOURCES as readonly string[]).includes(source)) return { error: "Unknown source." };
  await setAutoReply(db, workspace.id, source as LiveSource, on);
  refresh();
  return {};
}
