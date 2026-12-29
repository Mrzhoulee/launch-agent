import { z } from "zod";
import { claudeProblem, hasClaude, templatesAllowed } from "../config";
import type { Launch, Task, Workspace } from "../db/schema";
import { cleanDesign, designField, designRules } from "../design/copy";
import { CATALOG } from "../integrations/catalog";
import { LAUNCH_TYPE_INFO } from "../launch-types";
import { addDays, formatDay, isDate, isTime } from "../time";
import { SUBREDDIT } from "../payload";
import type { ActionPayload, Contact, DesignCopy } from "../types";
import { askStructured, ClaudeUnavailableError, WRITING_RULES } from "./claude";
import { DRAFT_BAR, draftCraft } from "./craft";
import { productFacts } from "./product";
import { playbookDraft } from "./templates";

const MAX_EMAILS_PER_TASK = 25;

/** design: the words for the picture that goes with it, when the piece has one. */
export type Draft = { payloads: ActionPayload[]; by: "claude" | "template"; design?: DesignCopy };

export type DraftContext = {
  workspace: Pick<Workspace, "voice" | "bannedWords" | "name">;
  launch: Launch;
  task: Task;
  today: string;
  /** The launch's contacts minus anyone on the do not contact list. */
  contacts: Contact[];
  /** What the image going out with this post shows, when it has one. */
  image?: string;
  /** How this launch's latest drafts start, so the next one does not sound the same. */
  recent?: string[];
};

type Written = { payloads: ActionPayload[]; design?: DesignCopy | null };

/** Writes the content for one planned task. Email tasks fan out to one email per contact. */
export async function draftTask(ctx: DraftContext): Promise<Draft> {
  const launch = { ...ctx.launch, contacts: ctx.contacts };
  if (hasClaude()) {
    try {
      const out = await draftWithClaude({ ...ctx, launch });
      const design = cleanDesign(out.design, ctx.task.kind, ctx.workspace.bannedWords);
      return { payloads: sanitize(out.payloads, launch, ctx.task), by: "claude", ...(design ? { design } : {}) };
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
  const growth = launch.type === "growth";
  return [
    `Launch: ${launch.name} (${LAUNCH_TYPE_INFO[launch.type].label})`,
    `What is launching: ${launch.product}`,
    `Audience: ${launch.audience}`,
    `Goal: ${launch.goal}`,
    launch.voice ? `Voice for this launch: ${launch.voice}` : "",
    growth ? "The product is already live. Write for a steady push for more users, not for a launch day." : `Launch day: ${launch.launchDate} (${formatDay(launch.launchDate)})`,
    ...productFacts(launch),
    ...prepLines(launch),
    "",
    `Task: ${task.title}`,
    `Tool: ${CATALOG[task.channel].name}`,
    `Goes out: ${task.dueDate} at ${task.dueTime}${growth ? "" : ` (${task.offsetDays === 0 ? "launch day" : task.offsetDays < 0 ? `${-task.offsetDays} days before launch` : `${task.offsetDays} days after launch`})`}`,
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

async function draftWithClaude(ctx: DraftContext): Promise<Written> {
  const { launch, task } = ctx;
  const system = systemPrompt(ctx.workspace);
  const context = [
    launchContext(launch, task),
    ctx.image ? `This post goes out with an image that shows: ${ctx.image}. Write text that works with it, without saying "this image".` : "",
    ctx.recent?.length ? `Already written for this launch. Do not reuse an opening, an angle or an example from these:\n${ctx.recent.map((r) => `- ${r}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const meta = CATALOG[task.channel];
  const limitLine = meta.limit ? `Keep it under ${meta.limit} characters.` : "";
  const craft = draftCraft(task.channel, task.kind);
  const design = designField(task.channel, task.kind);
  const internal = meta.audience === "team" || task.kind === "event";
  const ask = <T extends z.ZodType>(prompt: string, schema: T, maxTokens = 8_000) =>
    askStructured({
      workspaceId: launch.workspaceId,
      feature: "drafts",
      system,
      prompt: [context, prompt, craft ? `How to write it for ${meta.name}:\n${craft}` : "", designRules(task.channel, task.kind), internal ? "" : DRAFT_BAR].filter(Boolean).join("\n\n"),
      schema,
      maxTokens,
      effort: "medium",
      purpose: "draft",
    });

  switch (task.kind) {
    case "post":
    case "message": {
      const who = meta.audience === "team" ? "This is an internal message to the team." : "This is public.";
      const out: { text: string; design?: DesignCopy | null } = await ask(`${who} ${limitLine}\nWrite the ${task.kind}.`, z.object({ text: z.string(), ...design }));
      return { payloads: [{ kind: task.kind, text: out.text } as ActionPayload], design: out.design };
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
      return { payloads: out.emails.map((e) => ({ kind: "email", ...e })) };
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
      return { payloads: [{ kind: "event", ...out }] };
    }
    case "clip": {
      const { design: words, ...out }: ClipOut = await ask(
        `Plan a short vertical video for ${meta.name}: the hook said or shown in the first two seconds, a shot list, and the caption. ${limitLine}`,
        z.object({ hook: z.string(), caption: z.string(), shots: z.array(z.string()), lengthSeconds: z.number().int(), ...design }),
      );
      return { payloads: [{ kind: "clip", ...out }], design: words };
    }
    case "listing": {
      const rules =
        task.channel === "product_hunt"
          ? "Write a Product Hunt listing."
          : task.channel === "hacker_news"
            ? "Write a Show HN post: title starts with 'Show HN:' and stays under 80 characters, body is the text post written by the builder, plain and technical, firstComment answers the obvious first question. Leave tagline empty."
            : "Write a Reddit post. Leave tagline and firstComment empty.";
      const reddit = (task.channel === "reddit" ? { subreddit: z.string().describe(SUBREDDIT_HINT) } : {}) as { subreddit: z.ZodString };
      const { design: words, ...out }: ListingOut = await ask(rules, z.object({ title: z.string(), tagline: z.string(), body: z.string(), firstComment: z.string(), ...reddit, ...design }));
      return { payloads: [{ kind: "listing", ...out }], design: words };
    }
    case "article": {
      const { design: words, ...out }: ArticleOut = await ask(
        `Write a blog article for ${meta.name} in Markdown, 400 to 700 words, with a clear title and up to four tags.`,
        z.object({ title: z.string(), body: z.string(), tags: z.array(z.string()), ...design }),
        16_000,
      );
      return { payloads: [{ kind: "article", ...out }], design: words };
    }
    case "newsletter": {
      const { design: words, ...out }: NewsletterOut = await ask(
        "Write a newsletter for subscribers: subject line under 60 characters, preview text under 90 characters, and a plain text body under 250 words signed as [Your name].",
        z.object({ subject: z.string(), previewText: z.string(), body: z.string(), ...design }),
      );
      return { payloads: [{ kind: "newsletter", ...out }], design: words };
    }
  }
}

type WithDesign<K extends ActionPayload["kind"]> = Omit<Extract<ActionPayload, { kind: K }>, "kind"> & { design?: DesignCopy | null };
type ClipOut = WithDesign<"clip">;
type ListingOut = WithDesign<"listing">;
type ArticleOut = WithDesign<"article">;
type NewsletterOut = WithDesign<"newsletter">;

const SUBREDDIT_HINT =
  "The name of one real subreddit, without r/, where this audience already talks about this problem and a post like this is normally welcome. Empty when you are not sure it exists or allows it.";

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
        case "listing": {
          const { subreddit, ...rest } = p;
          const place = (subreddit ?? "").trim().replace(/^\/?r\//i, "");
          return {
            ...rest,
            title: clean(p.title),
            tagline: clean(p.tagline),
            body: clean(p.body),
            firstComment: clean(p.firstComment),
            ...(task.channel === "reddit" && SUBREDDIT.test(place) ? { subreddit: place } : {}),
          };
        }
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
