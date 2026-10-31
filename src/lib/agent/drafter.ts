import { z } from "zod";
import { hasClaude } from "../config";
import type { Launch, Task } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import { addDays, formatDay, isDate, isTime } from "../time";
import type { ActionPayload } from "../types";
import { askStructured } from "./claude";
import { playbookDraft } from "./templates";

const MAX_EMAILS_PER_TASK = 25;

export type Draft = { payloads: ActionPayload[]; by: "claude" | "template" };

/** Writes the content for one planned task. Email tasks fan out to one email per contact. */
export async function draftTask(launch: Launch, task: Task, today: string): Promise<Draft> {
  if (hasClaude()) {
    return { payloads: sanitize(await draftWithClaude(launch, task, today), launch, task), by: "claude" };
  }
  return { payloads: sanitize(playbookDraft(launch, task), launch, task), by: "template" };
}

const SYSTEM = [
  "You write launch content for B2B teams. A person approves everything you write before it goes out.",
  "Write like a sharp founder: plain words, specific, warm, no hype and no filler.",
  "Never invent customers, numbers, quotes, prices, links or features that are not in the launch details. If something is needed but unknown, write a short placeholder in square brackets such as [link].",
  "Do not use em dashes. Use at most two hashtags, and only on public social posts.",
].join("\n");

function launchContext(launch: Launch, task: Task): string {
  return [
    `Launch name: ${launch.name}`,
    `What is launching: ${launch.product}`,
    `Audience: ${launch.audience}`,
    `Goal: ${launch.goal}`,
    launch.voice ? `Voice: ${launch.voice}` : "",
    `Launch day: ${launch.launchDate} (${formatDay(launch.launchDate)})`,
    "",
    `Task: ${task.title}`,
    `Tool: ${CATALOG[task.channel].name}`,
    `Goes out: ${task.dueDate} at ${task.dueTime} (${task.offsetDays === 0 ? "launch day" : task.offsetDays < 0 ? `${-task.offsetDays} days before launch` : `${task.offsetDays} days after launch`})`,
    `Brief: ${task.brief}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function draftWithClaude(launch: Launch, task: Task, today: string): Promise<ActionPayload[]> {
  const context = launchContext(launch, task);
  const limit = CATALOG[task.channel].limit;
  const limitLine = limit ? `Keep it under ${limit} characters.` : "";

  switch (task.kind) {
    case "post":
    case "message": {
      const schema = z.object({ text: z.string() });
      const audience = task.kind === "message" && task.channel === "slack" ? "This is an internal team message." : "This is public.";
      const out = await askStructured({
        system: SYSTEM,
        prompt: `${context}\n\n${audience} ${limitLine}\nWrite the ${task.kind}.`,
        schema,
        maxTokens: 8_000,
        effort: "medium",
      });
      return [{ kind: task.kind, text: out.text } as ActionPayload];
    }

    case "email": {
      const contacts = launch.contacts.slice(0, MAX_EMAILS_PER_TASK);
      const schema = z.object({
        emails: z.array(z.object({ to: z.string(), toName: z.string(), subject: z.string(), body: z.string() })),
      });
      const list = contacts.length
        ? `Write one personal email for each of these contacts. Use their first name. Copy each email address exactly.\n${contacts.map((c) => `- ${c.name} <${c.email}>`).join("\n")}`
        : "There are no contacts yet. Write one email with an empty to field and toName.";
      const out = await askStructured({
        system: SYSTEM,
        prompt: `${context}\n\n${list}\nSign off as [Your name]. Plain text, no markdown.`,
        schema,
        maxTokens: 16_000,
        effort: "medium",
      });
      return out.emails.map((e) => ({ kind: "email", ...e }));
    }

    case "event": {
      const schema = z.object({
        title: z.string(),
        description: z.string(),
        date: z.string().describe("YYYY-MM-DD"),
        time: z.string().describe("HH:mm, 24 hour clock"),
        durationMinutes: z.number().int(),
        attendees: z.array(z.string()).describe("Email addresses to invite. Only use addresses from the contact list, or none for internal events."),
      });
      const contactList = launch.contacts.length
        ? `Contacts you may invite:\n${launch.contacts.map((c) => `- ${c.name} <${c.email}>`).join("\n")}`
        : "There are no external contacts. Leave attendees empty.";
      const out = await askStructured({
        system: SYSTEM,
        prompt: `${context}\n\nToday is ${today}. Pick a date between today and ${addDays(launch.launchDate, 14)}.\n${contactList}\nWrite the calendar event.`,
        schema,
        maxTokens: 8_000,
        effort: "medium",
      });
      return [{ kind: "event", ...out }];
    }

    case "clip": {
      const schema = z.object({
        hook: z.string().describe("The first line said or shown in the first two seconds."),
        caption: z.string(),
        shots: z.array(z.string()).describe("Shot list in order, one line per shot."),
        lengthSeconds: z.number().int(),
      });
      const out = await askStructured({
        system: SYSTEM,
        prompt: `${context}\n\nPlan a short vertical video for ${CATALOG[task.channel].name}. ${limitLine}`,
        schema,
        maxTokens: 8_000,
        effort: "medium",
      });
      return [{ kind: "clip", ...out }];
    }
  }
}

/** Final safety pass on whatever was drafted, from Claude or a template. */
function sanitize(payloads: ActionPayload[], launch: Launch, task: Task): ActionPayload[] {
  const known = new Map(launch.contacts.map((c) => [c.email.toLowerCase(), c]));
  const limit = CATALOG[task.channel].limit;
  const clean = (s: string) => s.replace(/\s*[\u2014\u2013]\s*/g, ", ").trim();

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
          // Only send to people the user listed. Anything else becomes a draft with no recipient.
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
      }
    });
}
