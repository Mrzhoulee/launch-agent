import { appUrl } from "../config";
import type { EmailPayload, EventPayload, IntegrationId } from "../types";
import { zonedToInstant } from "../time";
import type { GoogleScope } from "./catalog";

export type { GoogleScope };

/** The Ignita tool each Google permission connects. */
export const GOOGLE_TOOL = {
  gmail: "gmail",
  calendar: "google_calendar",
  sheets: "google_sheets",
  analytics: "google_analytics",
} as const satisfies Record<GoogleScope, IntegrationId>;

export function isGoogleScope(scope: string | null | undefined): scope is GoogleScope {
  return Boolean(scope && Object.hasOwn(GOOGLE_TOOL, scope));
}

export type GoogleSecrets = {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  scope: string;
};

const SCOPES: Record<GoogleScope, string[]> = {
  // compose sends and drafts; readonly lets the Inbox read replies and questions.
  gmail: ["https://www.googleapis.com/auth/gmail.compose", "https://www.googleapis.com/auth/gmail.readonly"],
  calendar: ["https://www.googleapis.com/auth/calendar.events"],
  // Only the sheet Ignita makes. It cannot see anything else in the person's Drive.
  sheets: ["https://www.googleapis.com/auth/drive.file"],
  analytics: ["https://www.googleapis.com/auth/analytics.readonly"],
};

/** Google lets people untick a permission while signing in, so check it was really given. */
export function googleGranted(scope: GoogleScope, secrets: GoogleSecrets): boolean {
  const granted = secrets.scope.split(" ");
  return SCOPES[scope].every((s) => granted.includes(s));
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function googleRedirectUri(): string {
  return `${appUrl()}/api/connect/google/callback`;
}

export function googleAuthUrl(scope: GoogleScope, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: ["openid", "email", ...SCOPES[scope]].join(" "),
    access_type: "offline",
    prompt: "consent",
    // Sheets and Analytics keep their own token, so neither can read mail.
    ...(scope === "gmail" || scope === "calendar" ? { include_granted_scopes: "true" } : {}),
    state,
  });
  return `${AUTH_URL}?${params}`;
}

/** Holds the state of a Sign in with Google until Google sends the person back. */
export const GOOGLE_SIGNIN_COOKIE = "google_signin";

/** Sign in with Google: only the email address, no access to Gmail or Calendar. */
export function googleSignInUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email",
    prompt: "select_account",
    state,
  });
  return `${AUTH_URL}?${params}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      ...body,
    }),
  });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || json.error) {
    throw new Error(`Google sign in failed: ${json.error_description ?? json.error ?? res.statusText}`);
  }
  return json;
}

export async function exchangeGoogleCode(code: string): Promise<{ secrets: GoogleSecrets; email: string | null }> {
  const json = await tokenRequest({
    code,
    grant_type: "authorization_code",
    redirect_uri: googleRedirectUri(),
  });
  if (!json.refresh_token) {
    throw new Error("Google did not return a refresh token. Remove the app from your Google account and connect again.");
  }
  return {
    secrets: {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: Date.now() + json.expires_in * 1000,
      scope: json.scope,
    },
    email: emailFromIdToken(json.id_token),
  };
}

/** Finishes Sign in with Google. Returns the account's email and whether Google has verified it. */
export async function exchangeGoogleSignIn(code: string): Promise<{ email: string | null; verified: boolean }> {
  const json = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: googleRedirectUri() });
  const claims = idTokenClaims(json.id_token);
  return { email: typeof claims.email === "string" ? claims.email : null, verified: claims.email_verified === true };
}

/** The id token comes straight from Google's token endpoint over TLS, so we only read it. */
function idTokenClaims(idToken: string | undefined): Record<string, unknown> {
  if (!idToken) return {};
  try {
    return JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

function emailFromIdToken(idToken: string | undefined): string | null {
  const email = idTokenClaims(idToken).email;
  return typeof email === "string" ? email : null;
}

/** Returns fresh secrets when the access token is about to expire, otherwise null. */
export async function refreshIfNeeded(secrets: GoogleSecrets): Promise<GoogleSecrets | null> {
  if (secrets.expiresAt - 60_000 > Date.now()) return null;
  const json = await tokenRequest({ refresh_token: secrets.refreshToken, grant_type: "refresh_token" });
  return {
    ...secrets,
    accessToken: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
    scope: json.scope ?? secrets.scope,
  };
}

async function googleApi<T>(token: string, url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `Google returned ${res.status}`);
  return json;
}

// Gmail

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

export function isEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

/** Removes line breaks so user or model text can never add email headers. */
function headerSafe(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeWord(value: string): string {
  const safe = headerSafe(value);
  return /^[\x20-\x7e]*$/.test(safe) ? safe : `=?UTF-8?B?${Buffer.from(safe, "utf8").toString("base64")}?=`;
}

export function buildRawEmail(email: Pick<EmailPayload, "to" | "toName" | "subject" | "body">): string {
  const lines: string[] = [];
  if (email.to) {
    if (!isEmail(email.to)) throw new Error(`"${email.to}" is not a valid email address.`);
    const name = headerSafe(email.toName).replace(/"/g, "'");
    lines.push(name ? `To: "${encodeWord(name)}" <${email.to.trim()}>` : `To: ${email.to.trim()}`);
  }
  lines.push(`Subject: ${encodeWord(email.subject)}`);
  lines.push("MIME-Version: 1.0");
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push("Content-Transfer-Encoding: base64");
  lines.push("");
  const body = Buffer.from(email.body, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  lines.push(body);
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

export async function gmailSend(token: string, raw: string): Promise<{ id: string }> {
  return googleApi(token, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { raw });
}

export async function gmailDraft(token: string, raw: string): Promise<{ id: string }> {
  return googleApi(token, "https://gmail.googleapis.com/gmail/v1/users/me/drafts", { message: { raw } });
}

// Gmail inbox

export function canReadGmail(secrets: Pick<GoogleSecrets, "scope"> | undefined): boolean {
  return Boolean(secrets?.scope?.includes("gmail.readonly"));
}

async function googleGet<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `Google returned ${res.status}`);
  return json;
}

export async function gmailListInbox(token: string, query: string, max = 15): Promise<{ id: string; threadId: string }[]> {
  const params = new URLSearchParams({ q: query, maxResults: String(max) });
  const res = await googleGet<{ messages?: { id: string; threadId: string }[] }>(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params}`);
  return res.messages ?? [];
}

type GmailPart = { mimeType?: string; body?: { data?: string }; parts?: GmailPart[]; headers?: { name: string; value: string }[] };

function findPart(part: GmailPart, mime: string): string | null {
  if (part.mimeType === mime && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
  for (const p of part.parts ?? []) {
    const found = findPart(p, mime);
    if (found) return found;
  }
  return null;
}

/** Keeps only what the sender wrote, without the quoted message below it. */
function newText(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/.test(line.trim()) || /^-{2,}\s*Original Message/i.test(line.trim()) || /^From: /.test(line)) break;
    if (line.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type GmailMessage = {
  id: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  messageId: string;
  references: string;
  body: string;
  receivedAt: Date;
  automated: boolean;
};

export async function gmailGetMessage(token: string, id: string): Promise<GmailMessage> {
  const msg = await googleGet<{ id: string; threadId: string; internalDate?: string; snippet?: string; payload?: GmailPart }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
  );
  const headers = new Map((msg.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
  const from = headers.get("from") ?? "";
  const fromEmail = (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();
  const fromName = from.includes("<") ? from.slice(0, from.indexOf("<")).replace(/"/g, "").trim() : "";
  const plain = msg.payload ? findPart(msg.payload, "text/plain") : null;
  const html = !plain && msg.payload ? findPart(msg.payload, "text/html") : null;
  const raw = plain ?? (html ? html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, " ") : msg.snippet ?? "");
  const precedence = (headers.get("precedence") ?? "").toLowerCase();
  const autoSubmitted = (headers.get("auto-submitted") ?? "no").toLowerCase();
  const automated =
    headers.has("list-unsubscribe") ||
    headers.has("list-id") ||
    ["bulk", "list", "junk"].includes(precedence) ||
    autoSubmitted !== "no" ||
    /no-?reply|do-?not-?reply|mailer-daemon|notifications?@|postmaster@/i.test(fromEmail);
  return {
    id: msg.id,
    threadId: msg.threadId,
    fromName,
    fromEmail,
    subject: headers.get("subject") ?? "",
    messageId: headers.get("message-id") ?? "",
    references: headers.get("references") ?? "",
    body: newText(raw).slice(0, 4000),
    receivedAt: msg.internalDate ? new Date(Number(msg.internalDate)) : new Date(),
    automated,
  };
}

/** A reply in the same Gmail thread, with the headers mail apps use to keep it threaded. */
export function buildReplyEmail(input: { to: string; toName: string; subject: string; body: string; inReplyTo: string; references: string }): string {
  if (!isEmail(input.to)) throw new Error(`"${input.to}" is not a valid email address.`);
  const subject = /^re:/i.test(input.subject.trim()) ? input.subject : `Re: ${input.subject}`;
  const name = headerSafe(input.toName).replace(/"/g, "'");
  const lines = [
    name ? `To: "${encodeWord(name)}" <${input.to.trim()}>` : `To: ${input.to.trim()}`,
    `Subject: ${encodeWord(subject)}`,
  ];
  const parent = headerSafe(input.inReplyTo);
  if (parent) {
    lines.push(`In-Reply-To: ${parent}`);
    lines.push(`References: ${headerSafe(`${input.references} ${parent}`)}`);
  }
  lines.push("MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "");
  lines.push(Buffer.from(input.body, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n"));
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

export async function gmailSendInThread(token: string, raw: string, threadId: string): Promise<{ id: string }> {
  return googleApi(token, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { raw, threadId });
}

// Calendar

export async function calendarInsert(
  token: string,
  event: EventPayload,
  timezone: string,
): Promise<{ id: string; htmlLink: string }> {
  const start = zonedToInstant(event.date, event.time, timezone);
  const end = new Date(start.getTime() + event.durationMinutes * 60_000);
  const attendees = event.attendees.filter(isEmail).map((email) => ({ email }));
  const query = attendees.length ? "?sendUpdates=all" : "";
  return googleApi(token, `https://www.googleapis.com/calendar/v3/calendars/primary/events${query}`, {
    summary: event.title,
    description: event.description,
    start: { dateTime: start.toISOString(), timeZone: timezone },
    end: { dateTime: end.toISOString(), timeZone: timezone },
    attendees,
  });
}
