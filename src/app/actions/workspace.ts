"use server";

import { fillSenderName } from "@/lib/sender";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ALERT_CHANNELS } from "@/lib/agent/alerts";
import { askManager } from "@/lib/agent/manager";
import { ClaudeUnavailableError } from "@/lib/agent/claude";
import { AccountError, createInvite, removeMember, revokeInvite } from "@/lib/accounts";
import { requireWorkspace } from "@/lib/auth/session";
import { cleanGroups, deleteContacts, importContacts, updateContact } from "@/lib/contact-book";
import { appUrl, hasEncryptionKey } from "@/lib/config";
import { claudeMessages, contacts, workspaces } from "@/lib/db/schema";
import { ALWAYS_ASK, CATALOG } from "@/lib/integrations/catalog";
import { validateFields } from "@/lib/integrations/fields";
import { tryConnection } from "@/lib/integrations/verify";
import { GOOGLE_TOOL, isEmail } from "@/lib/integrations/google";
import { revokeSignIn, type SignedInTokens } from "@/lib/integrations/oauth";
import { newId } from "@/lib/ids";
import { getConnection, isConnected, logActivity, readSecrets, upsertConnection } from "@/lib/store";
import { isTimezone } from "@/lib/time";
import { INTEGRATION_IDS, type IntegrationId, type Trust } from "@/lib/types";
import type { FormState, Result } from "./types";
import { assertSeatRoom, LimitError, lockedToolMessage, toolAllowed } from "@/lib/billing/usage";

function refresh() {
  revalidatePath("/app", "layout");
}

function isIntegration(id: string): id is IntegrationId {
  return (INTEGRATION_IDS as readonly string[]).includes(id);
}

// Tools

export async function connectFieldsAction(integrationId: string, values: Record<string, string>): Promise<Result> {
  if (!isIntegration(integrationId)) return { error: "Unknown tool." };
  const checked = validateFields(integrationId, values);
  if (!checked.ok) return { error: checked.error };
  const { db, workspace, user } = await requireWorkspace();
  if (!toolAllowed(workspace, integrationId)) return { error: lockedToolMessage(integrationId) };
  let ready: { secrets: Record<string, string>; label: string } = checked;
  try {
    ready = (await tryConnection(integrationId, checked.secrets)) ?? checked;
  } catch (err) {
    return { error: err instanceof Error ? err.message : `${CATALOG[integrationId].name} did not accept that. Try again.` };
  }
  try {
    await upsertConnection(db, { workspaceId: workspace.id, integrationId, secrets: ready.secrets, label: ready.label, connected: true });
  } catch (err) {
    console.error("Saving a connection failed", err);
    return { error: hasEncryptionKey() ? "The connection could not be saved. Try again." : "The server needs ENCRYPTION_KEY set before tools can be connected." };
  }
  await logActivity(db, { workspaceId: workspace.id, userId: user.id, level: "success", message: `${user.name} connected ${CATALOG[integrationId].name}.` });
  refresh();
  return {};
}

export async function setTrustAction(integrationId: string, trust: Trust): Promise<void> {
  if (!isIntegration(integrationId) || (trust !== "ask" && trust !== "auto")) return;
  if (trust === "auto" && ALWAYS_ASK.includes(integrationId)) return;
  const { db, workspace } = await requireWorkspace();
  await upsertConnection(db, { workspaceId: workspace.id, integrationId, trust });
  refresh();
}

export async function disconnectAction(integrationId: string): Promise<void> {
  if (!isIntegration(integrationId)) return;
  const { db, workspace, user } = await requireWorkspace();
  if (integrationId === "tiktok" || integrationId === "youtube") {
    const s = readSecrets<SignedInTokens>(await getConnection(db, workspace.id, integrationId));
    // Google drops everything the account gave Ignita at once, so YouTube is only taken back when no other Google tool is in use.
    let sharesGoogle = false;
    if (integrationId === "youtube") {
      for (const id of Object.values(GOOGLE_TOOL)) sharesGoogle ||= isConnected(await getConnection(db, workspace.id, id));
    }
    if (s?.accessToken && !sharesGoogle) await revokeSignIn(integrationId, s);
  }
  await upsertConnection(db, { workspaceId: workspace.id, integrationId, connected: false });
  if (workspace.alertChannel === integrationId) await db.update(workspaces).set({ alertChannel: null }).where(eq(workspaces.id, workspace.id));
  await logActivity(db, { workspaceId: workspace.id, userId: user.id, message: `${user.name} disconnected ${CATALOG[integrationId].name}.` });
  refresh();
}

// Settings

export async function saveSettingsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const text = (k: string) => String(form.get(k) ?? "").trim();
  const name = text("name");
  const timezone = text("timezone");
  const lookahead = Number(text("lookahead"));
  const quiet = form.get("quiet") === "on";
  const quietStart = Number(text("quietStart"));
  const quietEnd = Number(text("quietEnd"));
  const alert = text("alertChannel");

  if (!name) return { error: "Add a workspace name." };
  if (!isTimezone(timezone)) return { error: "Pick a valid timezone." };
  if (![24, 48, 72].includes(lookahead)) return { error: "Pick how far ahead Claude drafts." };
  if (quiet && (![...Array(24).keys()].includes(quietStart) || ![...Array(24).keys()].includes(quietEnd) || quietStart === quietEnd)) {
    return { error: "Quiet hours need a different start and end." };
  }
  if (alert && !(ALERT_CHANNELS as readonly string[]).includes(alert)) return { error: "Pick a chat tool for alerts." };

  const { db, workspace } = await requireWorkspace();
  if (alert && !toolAllowed(workspace, alert as IntegrationId)) return { error: lockedToolMessage(alert as IntegrationId) };
  await db
    .update(workspaces)
    .set({
      name: name.slice(0, 80),
      timezone,
      lookaheadHours: lookahead,
      quietStart: quiet ? quietStart : null,
      quietEnd: quiet ? quietEnd : null,
      senderName: text("senderName").slice(0, 80),
      voice: text("voice").slice(0, 1000),
      bannedWords: text("bannedWords")
        .split(/[,\n]/)
        .map((w) => w.trim())
        .filter(Boolean)
        .slice(0, 50),
      alertChannel: alert ? (alert as IntegrationId) : null,
    })
    .where(eq(workspaces.id, workspace.id));
  // Drafts written before the name was set still say [Your name]. Sign them now.
  await fillSenderName(db, workspace.id, text("senderName").slice(0, 80));
  refresh();
  return { saved: true };
}

export async function setPausedAction(paused: boolean): Promise<void> {
  const { db, workspace, user } = await requireWorkspace();
  await db.update(workspaces).set({ paused }).where(eq(workspaces.id, workspace.id));
  await logActivity(db, {
    workspaceId: workspace.id,
    userId: user.id,
    level: paused ? "warning" : "info",
    message: paused ? `${user.name} paused the agent. Nothing will be drafted or sent.` : `${user.name} resumed the agent.`,
  });
  refresh();
}

// Team

export async function createInviteAction(role: "owner" | "member"): Promise<Result & { link?: string }> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    await assertSeatRoom(db, workspace);
    const token = await createInvite(db, workspace.id, user, role === "owner" ? "owner" : "member");
    refresh();
    return { link: `${appUrl()}/join/${token}` };
  } catch (err) {
    return { error: err instanceof AccountError || err instanceof LimitError ? err.message : String(err) };
  }
}

export async function revokeInviteAction(inviteId: string): Promise<Result> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    await revokeInvite(db, workspace.id, user, inviteId);
  } catch (err) {
    return { error: err instanceof AccountError ? err.message : String(err) };
  }
  refresh();
  return {};
}

export async function removeMemberAction(memberId: string): Promise<Result> {
  const { db, workspace, user } = await requireWorkspace();
  try {
    await removeMember(db, workspace.id, user, memberId);
  } catch (err) {
    return { error: err instanceof AccountError ? err.message : String(err) };
  }
  refresh();
  return {};
}

// Contacts

export async function addContactAction(_prev: FormState, form: FormData): Promise<FormState> {
  const text = (k: string) => String(form.get(k) ?? "").trim();
  const email = text("email").toLowerCase();
  if (!isEmail(email)) return { error: "Use a valid email.", values: { name: text("name"), email, company: text("company"), groups: text("groups"), note: text("note") } };
  const { db, workspace } = await requireWorkspace();
  const [exists] = await db.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.workspaceId, workspace.id), eq(contacts.email, email))).limit(1);
  if (exists) return { error: "That email is already in your contacts." };
  await db.insert(contacts).values({
    id: newId("ctc"),
    workspaceId: workspace.id,
    name: (text("name") || email.split("@")[0]!).slice(0, 120),
    email,
    company: text("company").slice(0, 120),
    note: text("note").slice(0, 500),
    groups: cleanGroups(text("groups")),
    doNotContact: false,
    createdAt: new Date(),
  });
  refresh();
  return { saved: true };
}

export async function importContactsAction(csv: string, group: string): Promise<Result> {
  if (csv.length > 2_000_000) return { error: "That file is too large. Split it into parts under 2 MB." };
  const { db, workspace } = await requireWorkspace();
  const res = await importContacts(db, workspace.id, csv, cleanGroups(group));
  refresh();
  if (res.added + res.updated === 0) return { error: "No rows with a valid email were found. The file needs an email column." };
  return {
    message: `Added ${res.added}, updated ${res.updated}.${res.skipped.length ? ` Skipped ${res.skipped.length} rows without a valid email.` : ""}`,
  };
}

export async function updateContactAction(id: string, patch: { name?: string; company?: string; note?: string; groups?: string; doNotContact?: boolean }): Promise<void> {
  const { db, workspace } = await requireWorkspace();
  await updateContact(db, workspace.id, id, {
    ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 120) } : {}),
    ...(patch.company !== undefined ? { company: patch.company.trim().slice(0, 120) } : {}),
    ...(patch.note !== undefined ? { note: patch.note.trim().slice(0, 500) } : {}),
    ...(patch.groups !== undefined ? { groups: cleanGroups(patch.groups) } : {}),
    ...(patch.doNotContact !== undefined ? { doNotContact: patch.doNotContact } : {}),
  });
  refresh();
}

export async function deleteContactsAction(ids: string[]): Promise<void> {
  const { db, workspace } = await requireWorkspace();
  await deleteContacts(db, workspace.id, ids);
  refresh();
}

// Claude

export async function askClaudeAction(message: string): Promise<Result & { reply?: string; changes?: string[] }> {
  const { db, workspace, user } = await requireWorkspace();
  if (!message.trim()) return { error: "Ask Claude something." };
  try {
    const reply = await askManager(db, workspace, user, message);
    refresh();
    return { reply: reply.text, changes: reply.changes };
  } catch (err) {
    // One reply can take several actions, so they can run out halfway. Refreshing brings up the upgrade banner.
    if (err instanceof LimitError) refresh();
    if (err instanceof ClaudeUnavailableError || err instanceof LimitError) return { error: err.message };
    console.error("Claude manager failed", err);
    return { error: "Claude could not finish that. Try again in a moment." };
  }
}

export async function clearClaudeAction(): Promise<void> {
  const { db, workspace } = await requireWorkspace();
  await db.delete(claudeMessages).where(eq(claudeMessages.workspaceId, workspace.id));
  refresh();
}
