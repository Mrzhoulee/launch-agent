import { z } from "zod";
import { claudeProblem, hasClaude, templatesAllowed } from "../config";
import type { Launch, Task, Workspace } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import { LAUNCH_TYPE_INFO } from "../launch-types";
import { addDays, formatDay, isDate, isTime } from "../time";
import type { ActionPayload, Contact } from "../types";
import { askStructured, ClaudeUnavailableError, WRITING_RULES } from "./claude";
import { productFacts } from "./product";
import { playbookDraft } from "./templates";

const MAX_EMAILS_PER_TASK = 25;

export type Draft = { payloads: ActionPayload[]; by: "claude" | "template" };

export type DraftContext = {
  workspace: Pick<Workspace, "voice" | "bannedWords" | "name">;
  launch: Launch;
  task: Task;
  today: string;
  /** The launch's contacts minus anyone on the do not contact list. */
  contacts: Contact[];
  /** What the image going out with this post shows, when it has one. */
  image?: string;
};

/** Writes the content for one planned task. Email tasks fan out to one email per contact. */
export async function draftTask(ctx: DraftContext): Promise<Draft> {
  const launch = { ...ctx.launch, contacts: ctx.contacts };
  if (hasClaude()) {
    try {
      return { payloads: sanitize(await draftWithClaude({ ...ctx, launch }), launch, ctx.task), by: "claude" };
    } catch (err) {
      if (!(err instanceof ClaudeUnavailableError) || !templatesAllowed()) throw err;
    }
  } else if (!templatesAllowed()) {
    throw new ClaudeUnavailableError(claudeProblem() ?? undefined);
  }
  // Local testing without a key only.
  return { payloads: sanitize(playbookDraft(launch, ctx.task), launch, ctx.task), by: "template" };
}

export function systemPrompt(workspace: DraftContext["workspace"]): string {
  return [
    `You are Claude, writing launch content for ${workspace.name}. A person approves everything you write before it goes out.`,
    WRITING_RULES,
    workspace.voice ? `House voice: ${workspace.voice}` : "",
    workspace.bannedWords.length ? `Never use these words: ${workspace.bannedWords.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function launchContext(launch: Launch, task: Task): string {
  return [
    `Launch: ${launch.name} (${LAUNCH_TYPE_INFO[launch.type].label})`,
    `What is launching: ${launch.product}`,
    `Audience: ${launch.audience}`,
    `Goal: ${launch.goal}`,
    launch.voice ? `Voice for this launch: ${launch.voice}` : "",
    `Launch day: ${launch.launchDate} (${formatDay(launch.launchDate)})`,
    ...productFacts(launch),
    ...prepLines(launch),
    "",
    `Task: ${task.title}`,
    `Tool: ${CATALOG[task.channel].name}`,
    `Goes out: ${task.dueDate} at ${task.dueTime} (${task.offsetDays === 0 ? "launch day" : task.offsetDays < 0 ? `${-task.offsetDays} days before launch` : `${task.offsetDays} days after launch`})`,
    `Brief: ${task.brief}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The prep kit keeps every draft on the same story. Placeholders the team has not filled in are left out. */
function prepLines(launch: Launch): string[] {
  const kit = launch.prepKit;
  if (!kit) return [];
  const real = (t: string) => t && !/\[[^\]]+\]/.test(t);
  const messages = kit.messages.filter(real);
  return [
    real(kit.positioning.oneLiner) ? `Positioning: ${kit.positioning.oneLiner}` : "",
    messages.length ? `Key messages to repeat:\n${messages.map((m) => `- ${m}`).join("\n")}` : "",
  ];
}

function contactLine(c: Contact): string {
  return `- ${c.name} <${c.email}>${c.company ? `, ${c.company}` : ""}${c.note ? `. Note: ${c.note}` : ""}`;
}

async function draftWithClaude(ctx: DraftContext): Promise<ActionPayload[]> {
  const { launch, task } = ctx;
  const system = systemPrompt(ctx.workspace);
  const context = [
    launchContext(launch, task),
    ctx.image ? `This post goes out with an image that shows: ${ctx.image}. Write text that works with it, without saying "this image".` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const meta = CATALOG[task.channel];
  const limitLine = meta.limit ? `Keep it under ${meta.limit} characters.` : "";
  const ask = <T extends z.ZodType>(prompt: string, schema: T, maxTokens = 8_000) =>
    askStructured({ workspaceId: launch.workspaceId, feature: "drafts", system, prompt: `${context}\n\n${prompt}`, schema, maxTokens, effort: "medium", purpose: "draft" });

  switch (task.kind) {
    case "post":
    case "message": {
      const who = meta.audience === "team" ? "This is an internal message to the team." : "This is public.";
      const out = await ask(`${who} ${limitLine}\nWrite the ${task.kind}.`, z.object({ text: z.string() }));
      return [{ kind: task.kind, text: out.text } as ActionPayload];
    }
    case "email": {
      const contacts = ctx.contacts.slice(0, MAX_EMAILS_PER_TASK);
      const list = contacts.length
        ? `Write one personal email for each of these contacts. Use their first name and anything in their note. Copy each email address exactly.\n${contacts.map(contactLine).join("\n")}`
        : "There are no contacts yet. Write one email with an empty to field and toName.";
      const out = await ask(
        `${list}\nPlain text, no markdown.`,
        z.object({ emails: z.array(z.object({ to: z.string(), toName: z.string(), subject: z.string(), body: z.string() })) }),
        16_000,
      );
      return out.emails.map((e) => ({ kind: "email", ...e }));
    }
    case "event": {
      const contactList = ctx.contacts.length
        ? `Contacts you may invite:\n${ctx.contacts.map(contactLine).join("\n")}`
        : "There are no external contacts. Leave attendees empty.";
      const out = await ask(
        `Today is ${ctx.today}. Pick a date between today and ${addDays(launch.launchDate, 14)}.\n${contactList}\nWrite the calendar event.`,
        z.object({
          title: z.string(),
          description: z.string(),
          date: z.string().describe("YYYY-MM-DD"),
          time: z.string().describe("HH:mm, 24 hour clock"),
          durationMinutes: z.number().int(),
          attendees: z.array(z.string()).describe("Email addresses to invite, only from the contact list, or none for internal events."),
        }),
      );
      return [{ kind: "event", ...out }];
    }
    case "clip": {
      const out = await ask(
        `Plan a short vertical video for ${meta.name}: the hook said or shown in the first two seconds, a shot list, and the caption. ${limitLine}`,
        z.object({ hook: z.string(), caption: z.string(), shots: z.array(z.string()), lengthSeconds: z.number().int() }),
      );
      return [{ kind: "clip", ...out }];
    }
    case "listing": {
      const rules =
        task.channel === "product_hunt"
          ? "Write a Product Hunt listing: title is the product name under 40 characters, tagline under 60 characters, body is the description under 500 characters, firstComment is the maker comment."
          : task.channel === "hacker_news"
            ? "Write a Show HN post: title starts with 'Show HN:' and stays under 80 characters, body is the text post written by the builder, plain and technical, firstComment answers the obvious first question. Leave tagline empty."
            : "Write a Reddit post that follows typical subreddit rules: a genuine title under 300 characters and a body that shares the work and asks for feedback, not an ad. Leave tagline and firstComment empty.";
      const out = await ask(rules, z.object({ title: z.string(), tagline: z.string(), body: z.string(), firstComment: z.string() }));
      return [{ kind: "listing", ...out }];
    }
    case "article": {
      const out = await ask(
        `Write a blog article for ${meta.name} in Markdown, 400 to 700 words, with a clear title and up to four tags.`,
        z.object({ title: z.string(), body: z.string(), tags: z.array(z.string()) }),
        16_000,
      );
      return [{ kind: "article", ...out }];
    }
    case "newsletter": {
      const out = await ask(
        "Write a newsletter for subscribers: subject line under 60 characters, preview text under 90 characters, and a plain text body under 250 words signed as [Your name].",
        z.object({ subject: z.string(), previewText: z.string(), body: z.string() }),
      );
      return [{ kind: "newsletter", ...out }];
    }
  }
}

const clean = (s: string) => s.replace(/\s*[—–]\s*/g, ", ").trim();

/** Final safety pass on whatever was drafted, from Claude or a template. */
export function sanitize(payloads: ActionPayload[], launch: Launch, task: Task): ActionPayload[] {
  const known = new Map(launch.contacts.map((c) => [c.email.toLowerCase(), c]));
  const limit = CATALOG[task.channel].limit;

  return payloads
    .filter((p) => p.kind === task.kind)
    .map((p): ActionPayload => {
      switch (p.kind) {
        case "post":
        case "message": {
          const text = clean(p.text);
          return { ...p, text: limit && text.length > limit ? text.slice(0, limit - 1).trimEnd() + "…" : text };
        }
        case "email": {
          // Only send to people on the launch's list. Anything else becomes a draft with no recipient.
          const match = known.get(p.to.trim().toLowerCase());
          return {
            ...p,
            to: match ? match.email : "",
            toName: match ? match.name : "",
            subject: clean(p.subject).replace(/[\r\n]+/g, " "),
            body: clean(p.body),
          };
        }
        case "event":
          return {
            ...p,
            title: clean(p.title),
            description: clean(p.description),
            date: isDate(p.date) ? p.date : launch.launchDate,
            time: isTime(p.time) ? p.time : "10:00",
            durationMinutes: Math.max(15, Math.min(480, Math.round(p.durationMinutes || 30))),
            attendees: p.attendees.filter((e) => known.has(e.trim().toLowerCase())),
          };
        case "clip":
          return {
            ...p,
            hook: clean(p.hook),
            caption: clean(p.caption),
            shots: p.shots.map(clean).filter(Boolean).slice(0, 12),
            lengthSeconds: Math.max(5, Math.min(180, Math.round(p.lengthSeconds || 20))),
          };
        case "listing":
          return { ...p, title: clean(p.title), tagline: clean(p.tagline), body: clean(p.body), firstComment: clean(p.firstComment) };
        case "article":
          return { ...p, title: clean(p.title), body: clean(p.body), tags: p.tags.map((t) => t.trim()).filter(Boolean).slice(0, 4) };
        case "newsletter":
          return { ...p, subject: clean(p.subject).replace(/[\r\n]+/g, " "), previewText: clean(p.previewText), body: clean(p.body) };
      }
    });
}

/** Replaces [Your name] with the workspace's sender name. */
export function fillSender(payload: ActionPayload, senderName: string): ActionPayload {
  if (!senderName.trim()) return payload;
  return mapText(payload, (s) => s.replaceAll("[Your name]", senderName.trim()));
}

/** Applies a function to every text field of a payload. */
export function mapText(payload: ActionPayload, fn: (s: string) => string): ActionPayload {
  switch (payload.kind) {
    case "post":
    case "message":
      return { ...payload, text: fn(payload.text) };
    case "email":
      return { ...payload, subject: fn(payload.subject), body: fn(payload.body) };
    case "event":
      return { ...payload, title: fn(payload.title), description: fn(payload.description) };
    case "clip":
      return { ...payload, hook: fn(payload.hook), caption: fn(payload.caption), shots: payload.shots.map(fn) };
    case "listing":
      return { ...payload, title: fn(payload.title), tagline: fn(payload.tagline), body: fn(payload.body), firstComment: fn(payload.firstComment) };
    case "article":
      return { ...payload, title: fn(payload.title), body: fn(payload.body) };
    case "newsletter":
      return { ...payload, subject: fn(payload.subject), previewText: fn(payload.previewText), body: fn(payload.body) };
  }
}
