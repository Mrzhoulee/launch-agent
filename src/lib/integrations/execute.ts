import { isDemoMode } from "../config";
import type { Db } from "../db";
import { connections, type Action, type Workspace } from "../db/schema";
import { encryptJson } from "../crypto";
import { getConnection, readSecrets } from "../store";
import type { ActionPayload, ActionResult, IntegrationId } from "../types";
import { CATALOG } from "./catalog";
import {
  buildRawEmail,
  calendarInsert,
  gmailDraft,
  gmailSend,
  refreshIfNeeded,
  type GoogleSecrets,
} from "./google";
import { eq } from "drizzle-orm";

/** Thrown when a tool needs to be connected before the agent can use it. */
export class NotConnectedError extends Error {}

/** Runs an approved action against the real tool, or simulates it in demo mode. */
export async function executeAction(db: Db, workspace: Workspace, action: Action): Promise<ActionResult> {
  const meta = CATALOG[action.integrationId];
  const payload = action.payload;
  if (!meta.kinds.includes(payload.kind)) {
    throw new Error(`${meta.name} cannot handle a ${payload.kind}.`);
  }

  if (meta.connect.type === "handoff") {
    return handoff(action.integrationId, payload);
  }

  const connection = await getConnection(db, workspace.id, action.integrationId);
  if (!connection?.connectedAt) {
    if (isDemoMode()) {
      return { simulated: true, note: `Simulated. Connect ${meta.name} to do this for real.` };
    }
    throw new NotConnectedError(`Connect ${meta.name} so the agent can use it.`);
  }

  if (meta.connect.type === "webhook") {
    const secrets = readSecrets<{ url: string }>(connection);
    if (!secrets?.url) throw new NotConnectedError(`Reconnect ${meta.name}.`);
    if (payload.kind !== "message") throw new Error(`${meta.name} only sends messages.`);
    await postWebhook(action.integrationId, secrets.url, payload.text);
    return { note: `Posted to ${meta.name}.` };
  }

  // Google
  let secrets = readSecrets<GoogleSecrets>(connection);
  if (!secrets) throw new NotConnectedError(`Reconnect ${meta.name}.`);
  const fresh = await refreshIfNeeded(secrets);
  if (fresh) {
    secrets = fresh;
    await db.update(connections).set({ secrets: encryptJson(fresh) }).where(eq(connections.id, connection.id));
  }

  if (payload.kind === "email") {
    const raw = buildRawEmail(payload);
    if (payload.to) {
      const sent = await gmailSend(secrets.accessToken, raw);
      return { externalId: sent.id, url: `https://mail.google.com/mail/u/0/#sent/${sent.id}`, note: `Sent to ${payload.to}.` };
    }
    const draft = await gmailDraft(secrets.accessToken, raw);
    return {
      externalId: draft.id,
      url: "https://mail.google.com/mail/u/0/#drafts",
      note: "No recipient yet, so it was saved as a Gmail draft.",
    };
  }

  if (payload.kind === "event") {
    const event = await calendarInsert(secrets.accessToken, payload, workspace.timezone);
    return { externalId: event.id, url: event.htmlLink, note: "Added to Google Calendar." };
  }

  throw new Error(`${meta.name} cannot handle a ${payload.kind}.`);
}

function handoff(id: IntegrationId, payload: ActionPayload): ActionResult {
  const text = payload.kind === "post" ? payload.text : payload.kind === "clip" ? payload.caption : "";
  const q = encodeURIComponent(text);
  switch (id) {
    case "x":
      return { handoffUrl: `https://x.com/intent/post?text=${q}`, note: "Ready to publish in X." };
    case "linkedin":
      return { handoffUrl: `https://www.linkedin.com/feed/?shareActive=true&text=${q}`, note: "Ready to publish in LinkedIn." };
    case "tiktok":
      return { handoffUrl: "https://www.tiktok.com/upload", note: "Caption ready. Upload the clip in TikTok." };
    case "instagram":
      return { handoffUrl: "https://www.instagram.com/", note: "Caption ready. Post the clip in Instagram." };
    default:
      return { note: "Ready." };
  }
}

async function postWebhook(id: IntegrationId, url: string, text: string): Promise<void> {
  const body = id === "discord" ? { content: text } : { text };
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`${CATALOG[id].name} rejected the message (${res.status}). ${detail.slice(0, 200)}`.trim());
  }
}

/** Validates a webhook URL against the tool's known host, so the server never posts to arbitrary URLs. */
export function validateWebhookUrl(id: IntegrationId, url: string): string | null {
  const meta = CATALOG[id];
  if (meta.connect.type !== "webhook") return `${meta.name} does not use a webhook.`;
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return "Use an https URL.";
  } catch {
    return "That is not a valid URL.";
  }
  if (!meta.connect.prefixes.some((p) => trimmed.startsWith(p))) {
    return `Paste a ${meta.name} webhook URL. It starts with ${meta.connect.prefixes[0]}`;
  }
  return null;
}
