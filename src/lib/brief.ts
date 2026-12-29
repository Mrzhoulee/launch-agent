/**
 * A planned task's brief ends with one line on how it moves the goal. It is kept in the
 * brief itself, so Claude reads it when writing and a person can edit it with the rest.
 */
const LABEL = "Why it helps: ";

export const MAX_BRIEF = 1000;
const MAX_WHY = 240;

export function withWhy(brief: string, why: string | undefined): string {
  const reason = (why ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_WHY);
  if (!reason) return brief.trim().slice(0, MAX_BRIEF);
  const room = MAX_BRIEF - reason.length - LABEL.length - 2;
  return `${brief.trim().slice(0, room)}\n\n${LABEL}${reason}`;
}

/** Splits a brief back into what to write and why it helps. why is empty for tasks people add themselves. */
export function splitWhy(text: string): { brief: string; why: string } {
  const at = text.lastIndexOf(`\n${LABEL}`);
  if (at === -1) return { brief: text.trim(), why: "" };
  return { brief: text.slice(0, at).trim(), why: text.slice(at + 1 + LABEL.length).trim() };
}
