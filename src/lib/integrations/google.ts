import { appUrl } from "../config";
import type { EmailPayload, EventPayload } from "../types";
import { zonedToInstant } from "../time";

export type GoogleScope = "gmail" | "calendar";

export type GoogleSecrets = {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  scope: string;
};

const SCOPES: Record<GoogleScope, string[]> = {
  gmail: ["https://www.googleapis.com/auth/gmail.compose"],
  calendar: ["https://www.googleapis.com/auth/calendar.events"],
};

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
    include_granted_scopes: "true",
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

/** The id token comes straight from Google's token endpoint over TLS, so we only read it. */
function emailFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof payload.email === "string" ? payload.email : null;
  } catch {
    return null;
  }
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
