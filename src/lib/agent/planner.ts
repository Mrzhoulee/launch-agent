import { z } from "zod";
import { hasClaude } from "../config";
import type { Launch } from "../db/schema";
import { CATALOG, isChannel } from "../integrations/catalog";
import { LAUNCH_TYPE_GUIDANCE, LAUNCH_TYPE_INFO } from "../launch-types";
import { addDays, daysBetween, formatDay, isTime } from "../time";
import { ACTION_KINDS, type IntegrationId } from "../types";
import { askStructured, WRITING_RULES } from "./claude";
import { playbook, remapChannels, type RawTask } from "./templates";

export type LaunchBrief = Pick<
  Launch,
  "name" | "type" | "product" | "audience" | "goal" | "voice" | "launchDate" | "channels" | "contacts"
>;

export type PlannedTask = {
  offsetDays: number;
  dueDate: string;
  time: string;
  channel: IntegrationId;
  kind: RawTask["kind"];
  title: string;
  brief: string;
};

export type Plan = { tasks: PlannedTask[]; by: "claude" | "template" };

const MIN_OFFSET = -45;
const MAX_OFFSET = 21;
const MAX_TASKS = 60;

/** Builds a day by day launch plan. Claude plans it when connected, otherwise the starter playbook does. */
export async function buildPlan(launch: LaunchBrief, today: string): Promise<Plan> {
  if (hasClaude()) {
    const raw = await planWithClaude(launch, today);
    const tasks = normalizePlan(raw, launch, today);
    if (tasks.length > 0) return { tasks, by: "claude" };
  }
  return { tasks: normalizePlan(remapChannels(playbook(launch), launch.channels), launch, today), by: "template" };
}

/** Keeps only tasks the agent can actually do, on dates that have not passed. */
export function normalizePlan(raw: RawTask[], launch: Pick<LaunchBrief, "channels" | "launchDate">, today: string): PlannedTask[] {
  const allowed = new Set(launch.channels.filter(isChannel));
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
  const channels = launch.channels.filter(isChannel) as [IntegrationId, ...IntegrationId[]];
  if (channels.length === 0) return [];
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
    .map((id) => `- ${id} (${CATALOG[id].name}, ${CATALOG[id].category}): ${CATALOG[id].kinds.join(" or ")}. ${CATALOG[id].does}`)
    .join("\n");

  const system = [
    "You are Claude, running Launch Agent: you manage launches for startups and B2B teams so they do not have to.",
    "Plan the launch as a list of tasks. Each task is one piece of work for one tool: a post, an email, a calendar event, a team message, a short video plan, a launch site listing, an article or a newsletter.",
    "You draft every task ahead of time and the team approves it in a queue, so each brief must be specific enough to write from.",
    `This is a ${LAUNCH_TYPE_INFO[launch.type].label.toLowerCase()}. ${LAUNCH_TYPE_GUIDANCE[launch.type]}`,
    "Use each tool for what it is good at. Email is personal outreach to the contact list. Team chat is internal. Community, social and launch sites are public.",
    "Schedule Product Hunt listings a week or more ahead so the team can schedule them. Put Hacker News and Reddit on launch day morning.",
    WRITING_RULES,
  ].join("\n");

  const prompt = [
    `Today is ${today}. Launch day is ${launch.launchDate} (${formatDay(launch.launchDate)}), ${daysAway} days from today.`,
    `Only schedule tasks from today (offsetDays ${-daysAway} or later) up to ${MAX_OFFSET} days after launch. Aim for 15 to 35 tasks.`,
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

  const result = await askStructured({ system, prompt, schema, maxTokens: 32_000, purpose: "plan" });
  return result.tasks;
}

export function shiftDate(date: string, days: number): string {
  return addDays(date, days);
}
