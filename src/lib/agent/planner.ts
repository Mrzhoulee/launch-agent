import { z } from "zod";
import { claudeProblem, hasClaude, templatesAllowed } from "../config";
import type { Launch } from "../db/schema";
import { withWhy } from "../brief";
import { goalNumber } from "../goal";
import { CATALOG, isChannel } from "../integrations/catalog";
import { planTools, type PlanTools } from "../integrations/focus";
import { GROWTH_DAYS, LAUNCH_TYPE_GUIDANCE, LAUNCH_TYPE_INFO } from "../launch-types";
import { addDays, daysBetween, formatDay, isTime } from "../time";
import { ACTION_KINDS, PREP_AREAS, type IntegrationId, type LaunchType, type PlanPhase, type PrepArea } from "../types";
import { askStructured, ClaudeUnavailableError, WRITING_RULES } from "./claude";
import { MAX_PER_PLAN, planCraft } from "./craft";
import { productFacts } from "./product";
import { playbook, remapChannels, type RawTask } from "./templates";

export type LaunchBrief = Pick<
  Launch,
  "workspaceId" | "name" | "type" | "product" | "audience" | "goal" | "goalTarget" | "voice" | "launchDate" | "channels" | "contacts" | "productBrief"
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

/** A dated prep to-do that is not a post or an email: tech, finance, team, legal and the rest. */
export type PlannedPrep = { due: string; area: PrepArea; label: string; why: string };

/** note: why Claude did not plan it, when the starter playbook stepped in. */
export type Plan = { tasks: PlannedTask[]; by: "claude" | "template"; phases: PlanPhase[]; prep: PlannedPrep[]; note?: string };

/** A task this launch already has, drafted before or added by a person. */
export type DoneTask = { title: string; channel: IntegrationId };

const MIN_OFFSET = -45;
const MAX_OFFSET = 21;
const MAX_TASKS = 60;
/** Tools outside the focus list get this share of what the focus tools get, and never fewer than MIN_EXTRA. */
const EXTRA_SHARE = 1 / 3;
const MIN_EXTRA = 3;

/** The days a plan can use, counted from launchDate. A growth push has no launch day: day 0 starts it. */
export function offsetRange(type?: LaunchType): { min: number; max: number } {
  return type === "growth" ? { min: 0, max: GROWTH_DAYS - 1 } : { min: MIN_OFFSET, max: MAX_OFFSET };
}

/**
 * Builds a day by day launch plan. Claude plans it when connected, otherwise the starter playbook does.
 * tools says which of the picked tools the plan uses. Without it every picked tool counts as ready.
 */
export async function buildPlan(
  picked: LaunchBrief,
  today: string,
  tools: PlanTools = planTools(picked.channels, () => "connected"),
  done: DoneTask[] = [],
): Promise<Plan> {
  const launch = { ...picked, channels: [...tools.focus, ...tools.extra] };
  let note: string | undefined;
  if (hasClaude()) {
    try {
      const raw = await planWithClaude(launch, today, tools, done);
      const tasks = keepFocus(normalizePlan(raw.tasks, launch, today), tools, done);
      if (tasks.length > 0) {
        const phases = normalizePhases(raw.phases, launch.type);
        return { tasks, by: "claude", phases: phases.length ? phases : summarizeTasks(tasks, launch.type), prep: normalizePrep(raw.prep, launch, today) };
      }
      throw new Error("Claude did not plan any steps that fit before the launch date. Check the date and the tools you picked.");
    } catch (err) {
      if (!templatesAllowed()) throw err;
      note = err instanceof Error ? err.message : String(err);
    }
  } else if (!templatesAllowed()) {
    throw new ClaudeUnavailableError(claudeProblem() ?? undefined);
  }
  // Local testing without a key only.
  const tasks = normalizePlan(remapChannels(playbook(launch), launch.channels), launch, today);
  return { tasks, by: "template", phases: summarizeTasks(tasks, launch.type), prep: [], ...(note ? { note } : {}) };
}

function normalizePhases(raw: PlanPhase[], type?: LaunchType): PlanPhase[] {
  const { min, max } = offsetRange(type);
  return raw
    .map((p) => {
      const a = Math.max(min, Math.min(max, Math.round(p.fromOffset)));
      const b = Math.max(min, Math.min(max, Math.round(p.toOffset)));
      return { fromOffset: Math.min(a, b), toOffset: Math.max(a, b), title: p.title.trim().slice(0, 60), summary: p.summary.trim().slice(0, 400) };
    })
    .filter((p) => p.title && p.summary)
    .sort((x, y) => x.fromOffset - y.fromOffset)
    .slice(0, 6);
}

/** Prep to-dos get a date before or on launch day, or inside a growth push. Anything due in the past moves to today. */
function normalizePrep(raw: { offsetDays: number; area: PrepArea; label: string; why: string }[], launch: Pick<LaunchBrief, "launchDate" | "type">, today: string): PlannedPrep[] {
  const { min, max } = launch.type === "growth" ? offsetRange("growth") : { min: MIN_OFFSET, max: 0 };
  const seen = new Set<string>();
  const out: PlannedPrep[] = [];
  for (const p of raw) {
    const label = p.label.trim().slice(0, 160);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    const due = addDays(launch.launchDate, Math.max(min, Math.min(max, Math.round(p.offsetDays))));
    out.push({ due: due < today ? today : due, area: p.area, label, why: p.why.trim().slice(0, 300) });
  }
  out.sort((a, b) => a.due.localeCompare(b.due));
  return out.slice(0, 25);
}

function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A plain summary built from the tasks, for plans made without Claude or made before summaries existed. */
export function summarizeTasks(list: { offsetDays: number; channel: IntegrationId }[], type?: LaunchType): PlanPhase[] {
  const stretches: { title: string; match: (o: number) => boolean }[] =
    type === "growth"
      ? Array.from({ length: Math.ceil(GROWTH_DAYS / 7) }, (_, w) => ({ title: `Week ${w + 1}`, match: (o: number) => Math.floor(o / 7) === w }))
      : [
          { title: "Before launch", match: (o) => o < 0 },
          { title: "Launch day", match: (o) => o === 0 },
          { title: "After launch", match: (o) => o > 0 },
        ];
  return stretches.flatMap(({ title, match }) => {
    const items = list.filter((t) => match(t.offsetDays));
    if (items.length === 0) return [];
    const offsets = items.map((t) => t.offsetDays);
    const tools = [...new Set(items.map((t) => CATALOG[t.channel].name))];
    return [
      {
        fromOffset: Math.min(...offsets),
        toOffset: Math.max(...offsets),
        title,
        summary: `Claude writes ${items.length} ${items.length === 1 ? "piece" : "pieces"} for ${listNames(tools)}.`,
      },
    ];
  });
}

/**
 * Holds the plan to the focus tools. Anything else gets a small share, spread over the whole plan,
 * and a tool that only works once is never planned twice.
 */
export function keepFocus(tasks: PlannedTask[], tools: Pick<PlanTools, "focus">, done: DoneTask[] = []): PlannedTask[] {
  const used = new Map<IntegrationId, number>();
  // A launch site listing done in an earlier plan is not planned again.
  for (const t of done) if (MAX_PER_PLAN[t.channel] === 1) used.set(t.channel, 1);
  const capped = tasks.filter((t) => {
    const n = (used.get(t.channel) ?? 0) + 1;
    used.set(t.channel, n);
    return n <= (MAX_PER_PLAN[t.channel] ?? Infinity);
  });
  const extra = capped.filter((t) => !tools.focus.includes(t.channel));
  const focused = capped.length - extra.length;
  if (focused === 0) return capped;
  const room = Math.max(MIN_EXTRA, Math.round(focused * EXTRA_SHARE));
  if (extra.length <= room) return capped;
  const keep = new Set(Array.from({ length: room }, (_, i) => extra[Math.floor((i * extra.length) / room)]!));
  return capped.filter((t) => tools.focus.includes(t.channel) || keep.has(t));
}

/** The goal as arithmetic, so the plan aims at a number and not at being busy. Empty when the goal has no number. */
export function goalPace(launch: Pick<LaunchBrief, "goal" | "goalTarget" | "type" | "launchDate">, today: string): string {
  const target = launch.goalTarget ?? goalNumber(launch.goal);
  if (!target) return "";
  const start = launch.launchDate > today || launch.type !== "growth" ? today : launch.launchDate;
  const end = addDays(launch.launchDate, offsetRange(launch.type).max);
  const days = daysBetween(start, end) + 1;
  if (days < 7) return `The number to reach is ${target.toLocaleString("en-US")}, and this plan has ${days} days left.`;
  const weekly = Math.ceil(target / (days / 7));
  return `The number to reach is ${target.toLocaleString("en-US")}. This plan covers ${days} days, so that is about ${weekly.toLocaleString("en-US")} a week if it came in evenly.`;
}

/** Keeps only tasks the agent can actually do, on dates that have not passed. */
export function normalizePlan(raw: RawTask[], launch: Pick<LaunchBrief, "channels" | "launchDate"> & { type?: LaunchType }, today: string): PlannedTask[] {
  const { min, max } = offsetRange(launch.type);
  const allowed = new Set(launch.channels.filter(isChannel));
  const seen = new Set<string>();
  const out: PlannedTask[] = [];
  for (const t of raw) {
    if (!allowed.has(t.channel)) continue;
    if (!CATALOG[t.channel].kinds.includes(t.kind)) continue;
    const offsetDays = Math.max(min, Math.min(max, Math.round(t.offsetDays)));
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
      brief: withWhy(t.brief, t.why),
    });
  }
  out.sort((a, b) => (a.dueDate + a.time).localeCompare(b.dueDate + b.time));
  return out.slice(0, MAX_TASKS);
}

type ClaudePlan = { tasks: RawTask[]; phases: PlanPhase[]; prep: { offsetDays: number; area: PrepArea; label: string; why: string }[] };

async function planWithClaude(launch: LaunchBrief, today: string, use: PlanTools, done: DoneTask[]): Promise<ClaudePlan> {
  const channels = launch.channels.filter(isChannel) as [IntegrationId, ...IntegrationId[]];
  if (channels.length === 0) return { tasks: [], phases: [], prep: [] };
  const growth = launch.type === "growth";
  const dayWord = growth ? "Days from the start of the push. 0 is the first day." : "Days relative to launch day. Negative is before launch, 0 is launch day.";
  const schema = z.object({
    tasks: z.array(
      z.object({
        offsetDays: z.number().int().describe(dayWord),
        time: z.string().describe("Local time as HH:mm, 24 hour clock."),
        channel: z.enum(channels),
        kind: z.enum(ACTION_KINDS),
        title: z.string().describe("Short task name, under 60 characters."),
        brief: z
          .string()
          .describe(
            "Two to four sentences the writer can work from: the exact person it is for, the one angle (a problem, a result, a demo, a lesson or an objection), the fact from the product details it is built on, and what the reader does next.",
          ),
        why: z.string().describe("One short plain sentence to the founder on how this piece gets closer to the goal: who sees it and what they do next. No made up numbers."),
      }),
    ),
    prep: z
      .array(
        z.object({
          offsetDays: z.number().int().describe(`The day it should be done by. ${dayWord}`),
          area: z.enum(PREP_AREAS),
          label: z.string().describe("The to-do in a few plain words, like Load test the signup flow."),
          why: z.string().describe("One plain sentence on why it matters for this launch."),
        }),
      )
      .describe(
        growth
          ? "5 to 12 things the team should do that are not posts or emails and make the push pay off: tracking, landing page, onboarding, reviews, referrals and support."
          : "10 to 20 things the team must do to be ready that are not posts or emails: product, tech, finance, team, legal and support. Specific to this launch.",
      ),
    phases: z
      .array(
        z.object({
          fromOffset: z.number().int().describe(`First day of this stretch. ${dayWord}`),
          toOffset: z.number().int().describe(`Last day of this stretch. ${dayWord}`),
          title: z.string().describe("Two to four words, like Build interest."),
          summary: z.string().describe("One or two plain sentences: what happens in this stretch, on which tools, and what the team gets ready."),
        }),
      )
      .describe(
        growth
          ? "The whole push, one stretch per week, titled Week 1 to Week 4, in plain words a busy founder understands."
          : "The whole plan in three to five stretches of time, in order, in plain words a busy founder understands.",
      ),
  });

  const daysAway = daysBetween(today, launch.launchDate);
  const describe = (ids: IntegrationId[]) =>
    ids.map((id) => `- ${id} (${CATALOG[id].name}, ${CATALOG[id].category}): ${CATALOG[id].kinds.join(" or ")}. ${planCraft(id) || CATALOG[id].does}`).join("\n");
  // With no focus tool picked, the picked tools are the plan.
  const main = use.focus.length ? use.focus : use.extra;
  const extra = use.focus.length ? use.extra : [];

  const system = [
    "You are Claude, running Ignita: you prepare and run launches and ongoing distribution for startups and B2B teams so they do not have to.",
    growth
      ? "Plan the next four weeks of distribution as a list of tasks. Each task is one piece of work for one tool: a post, an email, a calendar event, a team message, a short video plan, a listing, an article or a newsletter."
      : "Plan the launch as a list of tasks. Each task is one piece of work for one tool: a post, an email, a calendar event, a team message, a short video plan, a launch site listing, an article or a newsletter.",
    "You draft every task ahead of time and the team approves it in a queue, so each brief must be specific enough to write from.",
    "",
    "The plan has one job: reach the goal. Choose every task like this:",
    "- Work backward from the number in the goal. Ask who the next people are, where they already are, and what would make them act this week. Plan the most direct route first: personal outreach and communities where people already ask about the problem usually beat posting to nobody.",
    "- Fewer, stronger tasks. Each one costs the founder time to read, approve and often post. Leave out any task when you cannot say who will see it and what they do next.",
    "- Every task has its own angle. Never plan the same message twice for two tools on the same day, and never plan filler like a countdown, a teaser with no news, or a motivational post.",
    "- Mix pieces that earn attention (useful on their own) with pieces that ask people to act. At least one in three asks.",
    "- Build each brief on facts in the product details. Do not plan a piece that needs a customer story, a number or a quote the team has not given you.",
    "",
    `This is a ${LAUNCH_TYPE_INFO[launch.type].label.toLowerCase()}. ${LAUNCH_TYPE_GUIDANCE[launch.type]}`,
    "Use each tool for what it is good at. Email is personal outreach to the contact list. Team chat is internal. Community, social and launch sites are public.",
    use.canva ? "Canva is connected: Claude also makes the design for every visual post, clip, listing and newsletter, so plan pieces where one strong picture helps." : "",
    growth
      ? "Spread the work so every week moves the number, and never pile it onto the first day. Each week builds on the one before."
      : "Schedule Product Hunt listings a week or more ahead so the team can schedule them. Put Hacker News and Reddit on launch day morning.",
    growth
      ? "Distribution is more than posts. Also plan, in prep, the work that makes it pay off, each with a date in the four weeks. For example: track where sign ups come from, sharpen the landing page headline, smooth onboarding, ask happy users for reviews, set up a referral offer, prepare answers to common questions."
      : "A launch is more than posts. Also plan the work the team must finish to be ready, in prep: product, tech, finance, team, legal and support, each with a date. For example: test signup and payments, set prices, check the servers can take launch traffic, give each person a launch day job, prepare support answers.",
    "Then sum up the plan in phases so the founder sees at a glance what happens when.",
    WRITING_RULES,
  ]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");

  const { max } = offsetRange(launch.type);
  const prompt = [
    ...(growth
      ? [
          `Today is ${today}. The product is already live. This push runs from ${launch.launchDate} (${formatDay(launch.launchDate)}, day 0) to ${addDays(launch.launchDate, max)} (day ${max}).`,
          `Only schedule tasks from day ${Math.max(0, -daysAway)} to day ${max}. Aim for 16 to 26 tasks across the four weeks.`,
        ]
      : [
          `Today is ${today}. Launch day is ${launch.launchDate} (${formatDay(launch.launchDate)}), ${daysAway} days from today.`,
          `Only schedule tasks from today (offsetDays ${-daysAway} or later) up to ${MAX_OFFSET} days after launch. Aim for 12 to 24 tasks.`,
        ]),
    "",
    `Launch name: ${launch.name}`,
    `${growth ? "The product" : "What is launching"}: ${launch.product}`,
    `Audience: ${launch.audience}`,
    `Goal: ${launch.goal}`,
    goalPace(launch, today),
    launch.voice ? `Voice: ${launch.voice}` : "",
    launch.contacts.length
      ? `Contacts for email outreach: ${launch.contacts.length}`
      : "Contacts for email outreach: none yet. Plan at most one email task, and put a prep to-do early on for listing the first people to write to and adding them to Contacts.",
    ...productFacts(launch),
    "",
    "The tools for this plan. They are ready to use. Leave one out when it does not suit this product or audience, and say nothing about it:",
    describe(main),
    ...(extra.length ? [`Also ready. Use these for at most ${MIN_EXTRA} to ${Math.round(24 * EXTRA_SHARE)} tasks in total, only where they clearly help the goal:`, describe(extra)] : []),
    ...(done.length
      ? [
          "Already written or planned for this launch. Do not plan these again, and pick new angles:",
          done
            .slice(-40)
            .map((t) => `- ${CATALOG[t.channel].name}: ${t.title}`)
            .join("\n"),
        ]
      : []),
  ]
    .filter((l) => l !== "")
    .join("\n");

  const result = await askStructured({ workspaceId: launch.workspaceId, feature: "plan", system, prompt, schema, maxTokens: 32_000, effort: "medium", purpose: "plan" });
  return { tasks: result.tasks, phases: result.phases, prep: result.prep };
}

export function shiftDate(date: string, days: number): string {
  return addDays(date, days);
}
