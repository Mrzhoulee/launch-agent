import { z } from "zod";
import { goalNumber } from "../goal";
import { CATALOG, isChannel } from "../integrations/catalog";
import { isFocus } from "../integrations/focus";
import { toolLive } from "../integrations/live";
import { readPage, type Page } from "../page-reader";
import { addDays, isDate } from "../time";
import { INTEGRATION_IDS, LAUNCH_TYPES, type IntegrationId, type LaunchType, type ProductBrief } from "../types";
import { askStructured } from "./claude";

export type QuickStart = {
  name: string;
  type: LaunchType;
  product: string;
  audience: string;
  goal: string;
  goalTarget: number | null;
  launchDate: string;
  link: string;
  channels: IntegrationId[];
};

/** What the person gives: their product link, and anything the page does not say. */
export type QuickStartInput = {
  link: string;
  notes: string;
  /** The tools this workspace can use right now. Claude only picks from these. Every tool when it is left out. */
  ready?: IntegrationId[];
};

/** What the setup screens send: the link, the situation they picked, their own words, and a date when the situation has one. */
export type SetupInput = QuickStartInput & { situation: string; type: LaunchType | null; date: string | null };

/** A problem the person can fix themselves. The message is shown as it is. */
export class QuickStartError extends Error {}

type Deps = { read?: (link: string) => Promise<Page>; ask?: typeof askStructured };

/** The link as typed, with https:// added when it has no scheme, so "fylla.io" works. Empty when nothing was typed. */
function normalizeLink(raw: string): string {
  const link = raw.trim();
  if (!link) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? link : `https://${link}`;
}

/** Reads the product page. When it cannot be read, the person's own words have to carry it, or they are told why. */
async function readProduct(rawLink: string, rawNotes: string, deps: Deps, retry: string): Promise<{ link: string; notes: string; page: Page | null }> {
  const link = normalizeLink(rawLink);
  const notes = rawNotes.trim().slice(0, 2000);
  if (!link && notes.length < 10) throw new QuickStartError("Paste your product link, or describe your product in a sentence or two.");
  let page: Page | null = null;
  if (link) {
    try {
      page = await (deps.read ?? readPage)(link);
    } catch (err) {
      if (notes.length < 10) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new QuickStartError(`Claude couldn't read that page. ${reason} ${retry}`);
      }
    }
  }
  return { link, notes, page };
}

const CHANNELS = INTEGRATION_IDS.filter((id) => isChannel(id) && toolLive(id)) as unknown as [IntegrationId, ...IntegrationId[]];

const SETUP_SHAPE = {
  name: z.string().describe("Short launch name, under 60 characters."),
  type: z.enum(LAUNCH_TYPES),
  product: z.string().describe("One or two sentences on what the product does, using only facts from the product page or the notes."),
  audience: z.string().describe("Who it is for, from the product page or the notes."),
  goal: z.string().describe("What counts as a good launch, with a number in it. Use the person's goal if given, otherwise a sensible one."),
  goalTarget: z.number().int().nullable().describe("The number in the goal, if there is one."),
  launchDate: z.string().describe("YYYY-MM-DD. If no date is given, use two weeks from today. For a growth push, the day it starts, usually today."),
  link: z.string().describe("The URL people should visit, if one was given. Otherwise empty."),
  channels: z.array(z.enum(CHANNELS)).describe("The tools for this launch: every focus tool that suits the product and audience, and another tool only when it clearly helps the goal."),
};

const BRIEF_SHAPE = {
  summary: z.string().describe("Two or three plain sentences: what the product is and why it matters to its audience."),
  whatItDoes: z.string().describe("One sentence."),
  whoItsFor: z.string().describe("One sentence."),
  features: z.array(z.string()).describe("Three to eight short phrases, only features the page states."),
  pricing: z.string().describe("Prices or plans the page states. Empty if it states none."),
  callToAction: z.string().describe("What the page asks visitors to do, like start a free trial. Empty if unclear."),
  gaps: z.array(z.string()).describe("Up to four things a first time visitor would want to know that the page does not make clear."),
};

const SYSTEM =
  "You are Claude inside Ignita. Fill in a launch setup from the person's product page and notes. If the product is already live and they want more users rather than a launch, use the growth type. Use only facts from the product page and the notes; leave out anything you would have to invent. Do not use em dashes.";

/** The page goes in whole: readPage already caps it, and prices usually sit near the bottom. */
function promptFor(today: string, page: Page | null, ready: IntegrationId[], extra: string[]): string {
  return [
    `Today is ${today}.`,
    `Tools that are ready to use. Pick only from these:\n${ready.map((c) => `- ${c}: ${CATALOG[c].name} (${CATALOG[c].category})${isFocus(c) ? ". Focus tool" : ""}`).join("\n")}`,
    page ? `Product page (${page.url}):\nTitle: ${page.title}\nDescription: ${page.description}\n\n${page.text}` : "",
    ...extra,
  ]
    .filter(Boolean)
    .join("\n\n");
}

type SetupOut = z.infer<z.ZodObject<typeof SETUP_SHAPE>>;

/** The tools Claude can pick from: the workspace's ready ones, or all of them when that is not known. */
function pickable(ready: IntegrationId[] | undefined): IntegrationId[] {
  const known = (ready ?? []).filter((id) => (CHANNELS as readonly IntegrationId[]).includes(id));
  return known.length ? known : [...CHANNELS];
}

/** Claude's picks that are ready to use. When none are, the ready focus tools. */
function safeChannels(picked: IntegrationId[], ready: IntegrationId[]): IntegrationId[] {
  const kept = [...new Set(picked)].filter((id) => ready.includes(id));
  return kept.length ? kept : ready.filter(isFocus);
}

/** Claude's answer made safe: the person's type and date win, the date is never in the past, and the link is the one they gave. */
function finish(out: SetupOut, today: string, link: string, ready: IntegrationId[], type?: LaunchType, date?: string): QuickStart {
  const kind = type ?? out.type;
  return {
    name: out.name,
    type: kind,
    product: out.product,
    audience: out.audience,
    goal: out.goal,
    goalTarget: goalNumber(out.goal) ?? out.goalTarget,
    launchDate:
      date && isDate(date) && date >= today ? date : isDate(out.launchDate) && out.launchDate >= today ? out.launchDate : kind === "growth" ? today : addDays(today, 14),
    link: link || (/^https?:\/\//.test(out.link) ? out.link : ""),
    channels: safeChannels(out.channels, ready),
  };
}

/** Reads the product page and fills in a launch setup from it and the person's note. */
export async function quickStart(workspaceId: string, input: QuickStartInput, today: string, deps: Deps = {}): Promise<QuickStart> {
  const { link, notes, page } = await readProduct(input.link, input.notes, deps, "Add a sentence or two about your product in the note and try again.");
  const ready = pickable(input.ready);
  const out = await (deps.ask ?? askStructured)({
    workspaceId,
    feature: "setup",
    system: SYSTEM,
    prompt: promptFor(today, page, ready, [notes ? `Notes from the person:\n${notes}` : ""]),
    schema: z.object(SETUP_SHAPE),
    maxTokens: 8_000,
    effort: "low",
    purpose: "plan",
  });
  return finish(out, today, link, ready);
}

/**
 * The setup screens' read: one Claude call fills in the launch and reads the page the way a
 * first time visitor would, so the person sees what is unclear before they create anything.
 */
export async function readSetup(workspaceId: string, input: SetupInput, today: string, deps: Deps = {}): Promise<{ setup: QuickStart; brief: ProductBrief | null }> {
  const { link, notes, page } = await readProduct(input.link, input.notes, deps, "Tell Claude about your product below and try again.");
  const ready = pickable(input.ready);
  const situation = input.situation.trim().slice(0, 200);
  const out = await (deps.ask ?? askStructured)({
    workspaceId,
    feature: "setup",
    system: `${SYSTEM} Also read the page the way a first time visitor would and note what it leaves unclear.`,
    prompt: promptFor(today, page, ready, [
      situation ? `What they are using Ignita for: ${situation}` : "",
      input.type ? `Launch type, already chosen: ${input.type}` : "",
      input.date ? `Date: ${input.date}` : "",
      notes ? `In their own words:\n${notes}` : "",
    ]),
    schema: z.object({ ...SETUP_SHAPE, ...BRIEF_SHAPE }),
    maxTokens: 10_000,
    effort: "low",
    purpose: "plan",
  });
  // A situation with no date starts today.
  const setup = finish(out, today, link, ready, input.type ?? undefined, input.date ?? (input.type === "growth" ? today : undefined));
  const brief: ProductBrief | null = page
    ? {
        by: "claude",
        url: page.url,
        readAt: new Date().toISOString(),
        pageTitle: page.title,
        summary: out.summary,
        whatItDoes: out.whatItDoes,
        whoItsFor: out.whoItsFor,
        features: out.features.slice(0, 8),
        pricing: out.pricing,
        callToAction: out.callToAction,
        gaps: out.gaps.slice(0, 4),
        ...(page.text.length < 300 ? { thin: true } : {}),
      }
    : null;
  return { setup, brief };
}
