import { z } from "zod";
import { hasClaude } from "../config";
import type { Launch } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import { addDays, daysBetween, formatDay, isTime } from "../time";
import { ACTION_KINDS, type ActionKind, type IntegrationId } from "../types";
import { askStructured } from "./claude";
import { playbook } from "./templates";

export type LaunchBrief = Pick<
  Launch,
  "name" | "product" | "audience" | "goal" | "voice" | "launchDate" | "channels" | "contacts"
>;

export type PlannedTask = {
  offsetDays: number;
  dueDate: string;
  time: string;
  channel: IntegrationId;
  kind: ActionKind;
  title: string;
  brief: string;
};

export type Plan = { tasks: PlannedTask[]; by: "claude" | "template" };

const MIN_OFFSET = -30;
const MAX_OFFSET = 14;
const MAX_TASKS = 40;

/** Builds a day by day launch plan. Uses Claude when a key is set, otherwise the starter playbook. */
export async function buildPlan(launch: LaunchBrief, today: string): Promise<Plan> {
  if (hasClaude()) {
    const raw = await planWithClaude(launch, today);
    const tasks = normalizePlan(raw, launch, today);
    if (tasks.length > 0) return { tasks, by: "claude" };
  }
  return { tasks: normalizePlan(playbook(launch), launch, today), by: "template" };
}

type RawTask = { offsetDays: number; time: string; channel: IntegrationId; kind: ActionKind; title: string; brief: string };

/** Keeps only tasks the agent can actually do, on dates that have not passed. */
export function normalizePlan(raw: RawTask[], launch: LaunchBrief, today: string): PlannedTask[] {
  const allowed = new Set(launch.channels);
  const seen = new Set<string>();
  const out: PlannedTask[] = [];
  for (const t of raw) {
    if (!allowed.has(t.channel)) continue;
    if (!CATALOG[t.channel].kinds.includes(t.kind)) continue;
    const offsetDays = Math.max(MIN_OFFSET, Math.min(MAX_OFFSET, Math.round(t.offsetDays)));
    const dueDate = addDays(launch.launchDate, offsetDays);
    if (dueDate < today) continue;
    const key = `${dueDate}|${t.channel}|${t.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      offsetDays,
      dueDate,
      time: isTime(t.time) ? t.time : "09:00",
      channel: t.channel,
      kind: t.kind,
      title: t.title.trim().slice(0, 120),
      brief: t.brief.trim().slice(0, 1000),
    });
  }
  out.sort((a, b) => (a.dueDate + a.time).localeCompare(b.dueDate + b.time));
  return out.slice(0, MAX_TASKS);
}

async function planWithClaude(launch: LaunchBrief, today: string): Promise<RawTask[]> {
  const channels = launch.channels as [IntegrationId, ...IntegrationId[]];
  const schema = z.object({
    tasks: z.array(
      z.object({
        offsetDays: z.number().int().describe("Days relative to launch day. Negative is before launch, 0 is launch day."),
        time: z.string().describe("Local time as HH:mm, 24 hour clock."),
        channel: z.enum(channels),
        kind: z.enum(ACTION_KINDS),
        title: z.string().describe("Short task name, under 60 characters."),
        brief: z.string().describe("One to three sentences telling the writer what this piece says and who it is for."),
      }),
    ),
  });

  const daysAway = daysBetween(today, launch.launchDate);
  const tools = channels
    .map((id) => `- ${id} (${CATALOG[id].name}): can make ${CATALOG[id].kinds.join(" or ")}`)
    .join("\n");

  const system = [
    "You plan product launches for B2B teams.",
    "A plan is a list of tasks. Each task is one piece of work for one tool: a post, an email, a calendar event, a team message, or a short video clip plan.",
    "An AI agent drafts every task the night before it is due and the team approves it in the morning, so each brief must be specific enough to write from.",
    "Spread the work: build anticipation and do outreach before launch, put the announcement on launch day across every tool, then follow up and recap after.",
    "Use each tool for what it is good at. Email is for personal outreach to the contact list. Team chat is internal. Community and social are public.",
    "Never invent customers, numbers, quotes or features that are not in the launch details.",
    "Write in plain language. Do not use em dashes.",
  ].join("\n");

  const prompt = [
    `Today is ${today}. Launch day is ${launch.launchDate} (${formatDay(launch.launchDate)}), ${daysAway} days from today.`,
    `Only schedule tasks from today (offsetDays ${-daysAway} or later) up to ${MAX_OFFSET} days after launch. Aim for 12 to 25 tasks.`,
    "",
    `Launch name: ${launch.name}`,
    `What is launching: ${launch.product}`,
    `Audience: ${launch.audience}`,
    `Goal: ${launch.goal}`,
    launch.voice ? `Voice: ${launch.voice}` : "",
    `Contacts for email outreach: ${launch.contacts.length}`,
    "",
    "Tools you can use:",
    tools,
  ]
    .filter((l) => l !== "")
    .join("\n");

  const result = await askStructured({ system, prompt, schema, maxTokens: 24_000 });
  return result.tasks;
}
