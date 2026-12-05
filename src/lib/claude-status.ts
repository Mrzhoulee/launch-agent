/**
 * Remembers, for a few minutes, that Claude cannot be used (no API credits, or a
 * bad key). While it is down, the app writes with the starter templates instead
 * of failing. Kept per server instance; the next call after the pause tries again.
 */

let downUntil = 0;
let downReason: string | null = null;

const PAUSE_MS = 10 * 60_000;

export function markClaudeDown(reason: string): void {
  downUntil = Date.now() + PAUSE_MS;
  downReason = reason;
}

/** Why Claude cannot be used right now, or null when it can. */
export function claudeDown(): string | null {
  return Date.now() < downUntil ? downReason : null;
}
