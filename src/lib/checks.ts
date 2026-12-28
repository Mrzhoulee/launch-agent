import type { ActionPayload, IntegrationId } from "./types";
import { videoProblems } from "./video-posting";

/**
 * Checks a draft before it can be approved. Runs in the browser for instant
 * feedback and again on the server, which is the one that counts.
 */

const PLACEHOLDER = /\[[^\]\n]{1,40}\]/g;

export function payloadText(payload: ActionPayload): string {
  switch (payload.kind) {
    case "post":
    case "message":
      return payload.text;
    case "email":
      return `${payload.subject}\n${payload.body}`;
    case "event":
      return `${payload.title}\n${payload.description}`;
    case "clip":
      return `${payload.hook}\n${payload.caption}\n${payload.shots.join("\n")}`;
    case "listing":
      return `${payload.title}\n${payload.tagline}\n${payload.body}\n${payload.firstComment}`;
    case "article":
      return `${payload.title}\n${payload.body}`;
    case "newsletter":
      return `${payload.subject}\n${payload.previewText}\n${payload.body}`;
  }
}

/** The text that counts against a platform's length limit. */
function limitedText(payload: ActionPayload): string | null {
  switch (payload.kind) {
    case "post":
    case "message":
      return payload.text;
    case "clip":
      return payload.caption;
    default:
      return null;
  }
}

export function checkPayload(
  payload: ActionPayload,
  opts: { limit?: number; bannedWords?: string[]; listingLimits?: { title?: number; tagline?: number }; tool?: IntegrationId } = {},
): string[] {
  const problems: string[] = [];
  const text = payloadText(payload);

  const placeholders = [...new Set(text.match(PLACEHOLDER) ?? [])];
  const others = placeholders.filter((p) => p.toLowerCase() !== "[your name]");
  if (others.length) {
    problems.push(`Fill in ${others.slice(0, 3).join(", ")} before approving.`);
  }
  if (others.length < placeholders.length) {
    problems.push("Add your name in Settings and Ignita signs every draft, or fill in [Your name] here.");
  }

  const limited = limitedText(payload);
  if (opts.limit && limited && limited.length > opts.limit) {
    problems.push(`It is ${limited.length - opts.limit} characters over the ${opts.limit} limit.`);
  }

  if (payload.kind === "listing" && opts.listingLimits) {
    if (opts.listingLimits.title && payload.title.length > opts.listingLimits.title) {
      problems.push(`The title is over ${opts.listingLimits.title} characters.`);
    }
    if (opts.listingLimits.tagline && payload.tagline.length > opts.listingLimits.tagline) {
      problems.push(`The tagline is over ${opts.listingLimits.tagline} characters.`);
    }
  }

  const banned = (opts.bannedWords ?? []).filter(Boolean);
  if (banned.length) {
    const lower = text.toLowerCase();
    const hits = banned.filter((w) => new RegExp(`(^|[^\\p{L}])${escapeRe(w.toLowerCase())}([^\\p{L}]|$)`, "u").test(lower));
    if (hits.length) problems.push(`Uses words you banned: ${hits.join(", ")}.`);
  }

  if (payload.kind === "email" && !payload.subject.trim()) problems.push("Add a subject.");
  if (opts.tool) problems.push(...videoProblems(opts.tool, payload));
  return problems;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Text to copy for a handoff item: everything the person pastes into the other tool. */
export function handoffText(payload: ActionPayload): string {
  switch (payload.kind) {
    case "post":
    case "message":
      return payload.text;
    case "clip":
      return payload.caption;
    case "listing":
      return [payload.title, payload.tagline, payload.body, payload.firstComment && `First comment:\n${payload.firstComment}`].filter(Boolean).join("\n\n");
    case "article":
      return `# ${payload.title}\n\n${payload.body}`;
    case "newsletter":
      return `${payload.subject}\n\n${payload.body}`;
    case "email":
      return `${payload.subject}\n\n${payload.body}`;
    case "event":
      return `${payload.title}\n${payload.description}`;
  }
}
