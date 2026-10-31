"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dispatchDue, runAction } from "@/lib/agent/dispatch";
import { createLaunch, planLaunch } from "@/lib/agent/launches";
import { runNightShift } from "@/lib/agent/night-shift";
import { parseContacts } from "@/lib/contacts";
import { getDb } from "@/lib/db";
import { actions, launches, workspaces } from "@/lib/db/schema";
import { CATALOG } from "@/lib/integrations/catalog";
import { validateWebhookUrl } from "@/lib/integrations/execute";
import { parseEditedPayload } from "@/lib/payload";
import { getWorkspace, logActivity, upsertConnection } from "@/lib/store";
import { isDate, isTimezone, localDate } from "@/lib/time";
import { INTEGRATION_IDS, type IntegrationId, type LaunchStatus, type Trust } from "@/lib/types";

export type FormState = { error?: string; saved?: boolean; values?: Record<string, string> };

function refreshAll() {
  revalidatePath("/", "layout");
}

function isIntegration(id: string): id is IntegrationId {
  return (INTEGRATION_IDS as readonly string[]).includes(id);
}

// Launches

export async function createLaunchAction(_prev: FormState, form: FormData): Promise<FormState> {
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const values = {
    name: text("name"),
    product: text("product"),
    audience: text("audience"),
    goal: text("goal"),
    voice: text("voice"),
    launchDate: text("launchDate"),
    contacts: text("contacts"),
  };
  const channels = form.getAll("channels").map(String).filter(isIntegration);
  const fail = (error: string): FormState => ({ error, values: { ...values, channels: channels.join(",") } });

  if (!values.name) return fail("Give the launch a name.");
  if (!values.product) return fail("Say what you are launching.");
  if (!values.audience) return fail("Say who it is for.");
  if (!values.goal) return fail("Set a goal so the agent knows what to push for.");
  if (!isDate(values.launchDate)) return fail("Pick a launch date.");
  if (channels.length === 0) return fail("Pick at least one tool for the agent to use.");

  const { contacts, invalid } = parseContacts(values.contacts);
  if (invalid.length > 0) return fail(`These contact lines need a valid email: ${invalid.slice(0, 3).join("; ")}`);

  const db = await getDb();
  const workspace = await getWorkspace(db);
  if (values.launchDate < localDate(new Date(), workspace.timezone)) return fail("The launch date has already passed.");

  let id: string;
  try {
    const launch = await createLaunch(db, workspace, {
      name: values.name.slice(0, 120),
      product: values.product.slice(0, 1000),
      audience: values.audience.slice(0, 500),
      goal: values.goal.slice(0, 500),
      voice: values.voice.slice(0, 500),
      launchDate: values.launchDate,
      channels,
      contacts,
    });
    id = launch.id;
  } catch (err) {
    return fail(`The plan could not be built: ${err instanceof Error ? err.message : String(err)}`);
  }
  refreshAll();
  redirect(`/launches/${id}`);
}

async function ownLaunch(launchId: string) {
  const db = await getDb();
  const workspace = await getWorkspace(db);
  const [launch] = await db
    .select()
    .from(launches)
    .where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id)))
    .limit(1);
  if (!launch) throw new Error("That launch does not exist.");
  return { db, workspace, launch };
}

export async function replanAction(launchId: string): Promise<{ error?: string }> {
  try {
    const { db, workspace, launch } = await ownLaunch(launchId);
    await planLaunch(db, workspace, launch);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
  refreshAll();
  return {};
}

export async function setLaunchStatusAction(launchId: string, status: LaunchStatus): Promise<void> {
  const { db, workspace, launch } = await ownLaunch(launchId);
  await db.update(launches).set({ status }).where(eq(launches.id, launch.id));
  await logActivity(db, {
    workspaceId: workspace.id,
    launchId: launch.id,
    message: status === "paused" ? "Paused. The agent will not draft or send anything." : "Resumed.",
  });
  refreshAll();
}

// Night shift

export async function runNightShiftAction(): Promise<{ summary: string }> {
  const db = await getDb();
  const workspace = await getWorkspace(db);
  const run = await runNightShift(db, workspace, { trigger: "manual" });
  refreshAll();
  return { summary: run.summary ?? "" };
}

// Queue

async function ownAction(actionId: string) {
  const db = await getDb();
  const workspace = await getWorkspace(db);
  const [action] = await db
    .select()
    .from(actions)
    .where(and(eq(actions.id, actionId), eq(actions.workspaceId, workspace.id)))
    .limit(1);
  if (!action) throw new Error("That item no longer exists.");
  return { db, workspace, action };
}

export async function approveAction(actionId: string, edited?: unknown): Promise<{ error?: string }> {
  const { db, workspace, action } = await ownAction(actionId);
  if (action.status !== "pending") return { error: "This item was already handled." };

  let payload = action.payload;
  if (edited !== undefined) {
    const parsed = parseEditedPayload(edited);
    if (!parsed.ok) return { error: parsed.error };
    if (parsed.payload.kind !== action.payload.kind) return { error: "That edit does not match this item." };
    payload = parsed.payload;
    // Recipients are never changed from the browser.
    if (payload.kind === "email" && action.payload.kind === "email") {
      payload = { ...payload, to: action.payload.to, toName: action.payload.toName };
    }
  }

  await db
    .update(actions)
    .set({ status: "approved", payload, decidedAt: new Date() })
    .where(and(eq(actions.id, action.id), eq(actions.status, "pending")));
  if (action.scheduledFor <= new Date()) await runAction(db, workspace, action.id);
  refreshAll();
  return {};
}

export async function skipAction(actionId: string): Promise<void> {
  const { db, action } = await ownAction(actionId);
  await db
    .update(actions)
    .set({ status: "rejected", decidedAt: new Date() })
    .where(and(eq(actions.id, action.id), eq(actions.status, "pending")));
  refreshAll();
}

export async function approveAllAction(launchId: string): Promise<void> {
  const { db, workspace, launch } = await ownLaunch(launchId);
  await db
    .update(actions)
    .set({ status: "approved", decidedAt: new Date() })
    .where(and(eq(actions.launchId, launch.id), eq(actions.status, "pending")));
  await dispatchDue(db, workspace);
  refreshAll();
}

/** Sends an approved item right away, or retries one that failed. */
export async function sendNowAction(actionId: string): Promise<{ error?: string }> {
  const { db, workspace, action } = await ownAction(actionId);
  if (action.status !== "approved" && action.status !== "failed") return { error: "This item cannot be sent now." };
  await db
    .update(actions)
    .set({ status: "approved", scheduledFor: new Date(), error: null })
    .where(eq(actions.id, action.id));
  const result = await runAction(db, workspace, action.id);
  refreshAll();
  return result?.status === "failed" ? { error: result.error ?? "It failed again." } : {};
}

// Tools

export async function saveWebhookAction(integrationId: string, url: string): Promise<{ error?: string }> {
  if (!isIntegration(integrationId)) return { error: "Unknown tool." };
  const problem = validateWebhookUrl(integrationId, url);
  if (problem) return { error: problem };
  const db = await getDb();
  const workspace = await getWorkspace(db);
  await upsertConnection(db, {
    workspaceId: workspace.id,
    integrationId,
    secrets: { url: url.trim() },
    label: `Webhook ending ${url.trim().slice(-6)}`,
    connected: true,
  });
  await logActivity(db, { workspaceId: workspace.id, level: "success", message: `Connected ${CATALOG[integrationId].name}.` });
  refreshAll();
  return {};
}

export async function setTrustAction(integrationId: string, trust: Trust): Promise<void> {
  if (!isIntegration(integrationId) || (trust !== "ask" && trust !== "auto")) return;
  const db = await getDb();
  const workspace = await getWorkspace(db);
  await upsertConnection(db, { workspaceId: workspace.id, integrationId, trust });
  refreshAll();
}

export async function disconnectAction(integrationId: string): Promise<void> {
  if (!isIntegration(integrationId)) return;
  const db = await getDb();
  const workspace = await getWorkspace(db);
  await upsertConnection(db, { workspaceId: workspace.id, integrationId, connected: false });
  await logActivity(db, { workspaceId: workspace.id, message: `Disconnected ${CATALOG[integrationId].name}.` });
  refreshAll();
}

export async function saveWorkspaceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const name = String(form.get("name") ?? "").trim();
  const timezone = String(form.get("timezone") ?? "").trim();
  const nightHour = Number(form.get("nightHour"));
  if (!name) return { error: "Add a workspace name." };
  if (!isTimezone(timezone)) return { error: "Pick a valid timezone." };
  if (!Number.isInteger(nightHour) || nightHour < 0 || nightHour > 23) return { error: "Pick an hour for the night shift." };
  const db = await getDb();
  const workspace = await getWorkspace(db);
  await db.update(workspaces).set({ name: name.slice(0, 80), timezone, nightHour }).where(eq(workspaces.id, workspace.id));
  refreshAll();
  return { saved: true };
}
