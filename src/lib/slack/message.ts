import { createHash } from "node:crypto";
import { draftProblems } from "../agent/decide";
import { appUrl } from "../config";
import type { Action, Workspace } from "../db/schema";
import { CATALOG, KIND_LABEL } from "../integrations/catalog";
import { formatDay, formatDayTime, formatDuration } from "../time";
import type { ActionPayload } from "../types";

/** How a draft looks in Slack. Only builds messages: nothing here reads the database or sends. */

export type SlackMessage = { text: string; blocks: unknown[] };

export type Draft = {
  action: Action;
  launchName: string;
  taskTitle: string;
  /** Ignita cannot post to this tool itself, so the person does it after approving. */
  youPost: boolean;
};

/** Slack takes 3000 characters in one block. */
const BLOCK = 2900;
/** Longer drafts are read in Ignita, so nobody approves something they only saw part of. */
const LONGEST = 9000;

/** Slack reads &, < and > as its own codes, so a name like <!channel> would alert everyone. A line break could fake a line. */
export function plain(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Goes on each button. It changes with anything the person saw, so an old button cannot approve a newer draft. */
export function draftVersion(action: Pick<Action, "payload" | "scheduledFor" | "assets">): string {
  return createHash("sha256")
    .update(JSON.stringify([action.payload, action.scheduledFor.getTime(), action.assets.filter((a) => a.type !== "design")]))
    .digest("hex")
    .slice(0, 16);
}

/** A waiting draft with its buttons. */
export function draftMessage(workspace: Workspace, draft: Draft, opts: { now?: Date; note?: string } = {}): SlackMessage {
  const { action } = draft;
  const text = draftText(action.payload);
  const tooLong = text.length > LONGEST;
  const problems = draftProblems(workspace, action);
  // A finished video is watched and approved in Ignita, where TikTok's and YouTube's rules are shown next to the button.
  const video = action.payload.kind === "clip" && Boolean(action.payload.videoUrl);
  const canApprove = !tooLong && !video && problems.length === 0;
  const value = `${action.id}.${draftVersion(action)}`;

  const notes = [
    opts.note,
    action.assets.some((a) => a.type === "image") ? "Goes out with an image. Open Ignita to see it." : null,
    draft.youPost ? `After you approve, you post it yourself in ${CATALOG[action.integrationId].name}. Ignita fills it in for you.` : null,
    tooLong ? "This one is too long to show here. Read and approve it in Ignita." : null,
    video && !problems.length ? "This one has a video. Watch it and approve it in Ignita." : null,
    problems.length ? `Fix this in Ignita first: ${problems.join(" ")}` : null,
  ].filter((n): n is string => Boolean(n));

  return {
    text: `${kindName(action)} for ${plain(draft.launchName)} ${canApprove || tooLong || (video && !problems.length) ? "needs your OK" : "needs a fix before it can go out"}`,
    blocks: [
      mrkdwn([`${title(draft)}. ${goesOut(action, workspace.timezone, opts.now ?? new Date())}`, ...recipient(action.payload)].join("\n")),
      ...body(tooLong ? split(text).slice(0, 1) : split(text)),
      ...context(notes.map(plain).join("\n")),
      {
        type: "actions",
        elements: [
          ...(canApprove ? [{ ...button("approve", "Approve"), style: "primary", value }] : []),
          { ...button("deny", "Deny"), style: "danger", value },
          { ...button("open", "Open in Ignita"), url: `${appUrl()}/app?launch=${action.launchId}` },
        ],
      },
    ],
  };
}

/** The same message once it is decided: a last line that says what happened, and at most one place to go next. */
export function decidedMessage(draft: Draft, line: string, next?: { text: string; url: string }): SlackMessage {
  const text = draftText(draft.action.payload);
  return {
    text: plain(line),
    blocks: [
      mrkdwn([title(draft), ...recipient(draft.action.payload)].join("\n")),
      ...body(text.length > LONGEST ? split(text).slice(0, 1) : split(text)),
      ...context(plain(line)),
      ...go(next),
    ],
  };
}

/** A short message with nothing to decide, like a private note to one person. */
export function noteMessage(line: string, next?: { text: string; url: string }): SlackMessage {
  return { text: plain(line), blocks: [mrkdwn(plain(line)), ...go(next)] };
}

function kindName(action: Action): string {
  return `${CATALOG[action.integrationId].name} ${KIND_LABEL[action.kind].toLowerCase()}`;
}

function title(draft: Draft): string {
  return `*${CATALOG[draft.action.integrationId].name}: ${plain(draft.taskTitle)}*\n${plain(draft.launchName)}`;
}

function goesOut(action: Action, tz: string, now: Date): string {
  return action.scheduledFor <= now ? "Goes out as soon as you approve." : `Goes out ${formatDayTime(action.scheduledFor, tz)}.`;
}

function recipient(payload: ActionPayload): string[] {
  if (payload.kind !== "email") return [];
  if (!payload.to) return ["No recipient yet. It will be saved as a draft."];
  return [`To ${plain(payload.toName ? `${payload.toName} (${payload.to})` : payload.to)}`];
}

/** Everything that goes out, as the person reading it should see it. */
function draftText(payload: ActionPayload): string {
  switch (payload.kind) {
    case "post":
    case "message":
      return payload.text;
    case "email":
      return `Subject: ${payload.subject}\n\n${payload.body}`;
    case "event":
      return paragraphs(
        [
          payload.title,
          `${formatDay(payload.date)} at ${payload.time} for ${formatDuration(payload.durationMinutes)}`,
          payload.attendees.length ? `Invites ${payload.attendees.join(", ")}` : "Internal, no invites",
        ].join("\n"),
        payload.description,
      );
    case "clip":
      return paragraphs(
        payload.hook,
        payload.shots.map((shot, i) => `${i + 1}. ${shot}`).join("\n"),
        `Caption: ${payload.caption}`,
        `About ${payload.lengthSeconds} seconds`,
      );
    case "listing":
      return paragraphs([payload.title, payload.tagline].filter(Boolean).join("\n"), payload.body, payload.firstComment && `First comment:\n${payload.firstComment}`);
    case "article":
      return paragraphs([payload.title, payload.tags.length ? `Tags: ${payload.tags.join(", ")}` : ""].filter(Boolean).join("\n"), payload.body);
    case "newsletter":
      return paragraphs(`Subject: ${payload.subject}\nPreview: ${payload.previewText}`, payload.body);
  }
}

const paragraphs = (...parts: string[]) => parts.filter((p) => p.trim()).join("\n\n");

/** Cuts long text into blocks, at a space or line break when there is one. */
function split(text: string): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > BLOCK) {
    const space = Math.max(rest.lastIndexOf(" ", BLOCK), rest.lastIndexOf("\n", BLOCK));
    const at = space > 0 ? space : BLOCK;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trim();
  }
  return rest ? [...out, rest] : out;
}

const mrkdwn = (text: string) => ({ type: "section", text: { type: "mrkdwn", text } });
const body = (parts: string[]) => parts.map((text) => ({ type: "section", text: { type: "plain_text", text } }));
const context = (text: string) => (text ? [{ type: "context", elements: [{ type: "mrkdwn", text }] }] : []);
const button = (action_id: string, text: string) => ({ type: "button", action_id, text: { type: "plain_text", text } });
const go = (next?: { text: string; url: string }) => (next ? [{ type: "actions", elements: [{ ...button("open", next.text), url: next.url }] }] : []);
