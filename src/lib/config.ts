import { claudeDown } from "./claude-status";

/** Server side settings read from the environment. */

export function isDemoMode(): boolean {
  return (process.env.DEMO_MODE ?? "true").toLowerCase() !== "false";
}

export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

/**
 * Starter templates are only for trying the app on your own computer without a key.
 * On the live site every plan, summary and draft comes from Claude.
 */
export function templatesAllowed(): boolean {
  return isDemoMode() && process.env.NODE_ENV !== "production";
}

/** Why Claude cannot work right now, in plain words, or null when it can. */
export function claudeProblem(): string | null {
  if (!process.env.ANTHROPIC_API_KEY) return "Claude is not connected. Add ANTHROPIC_API_KEY on the server.";
  return claudeDown();
}

/** True when Claude can write: a key is set and the last call did not fail for credits or a bad key. */
export function hasClaude(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY) && !claudeDown();
}

/** Claude model for planning, rewriting and the launch manager. */
export function claudeModel(): string {
  return process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
}

/** Claude model for high volume drafting. Haiku keeps generous plan limits affordable; set ANTHROPIC_DRAFT_MODEL to change it. */
export function claudeDraftModel(): string {
  return process.env.ANTHROPIC_DRAFT_MODEL || "claude-haiku-5-5";
}

export function hasGoogleOAuth(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function hasCanvaOAuth(): boolean {
  return Boolean(process.env.CANVA_CLIENT_ID && process.env.CANVA_CLIENT_SECRET);
}

export function defaultTimezone(): string {
  return process.env.DEFAULT_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** Production refuses to store tool credentials without a real key. */
export function hasEncryptionKey(): boolean {
  return Boolean(process.env.ENCRYPTION_KEY?.trim()) || process.env.NODE_ENV !== "production";
}
