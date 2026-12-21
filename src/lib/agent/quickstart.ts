import { z } from "zod";
import { CATALOG, isChannel } from "../integrations/catalog";
import { readPage, type Page } from "../page-reader";
import { addDays, isDate } from "../time";
import { INTEGRATION_IDS, LAUNCH_TYPES, type IntegrationId, type LaunchType } from "../types";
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
export type QuickStartInput = { link: string; notes: string };

/** A problem the person can fix themselves. The message is shown as it is. */
export class QuickStartError extends Error {}

type Deps = { read?: (link: string) => Promise<Page>; ask?: typeof askStructured };

/** The link as typed, with https:// added when it has no scheme, so "fylla.io" works. Empty when nothing was typed. */
function normalizeLink(raw: string): string {
  const link = raw.trim();
  if (!link) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? link : `https://${link}`;
}

/** Reads the product page and fills in a launch setup from it and the person's note. */
export async function quickStart(workspaceId: string, input: QuickStartInput, today: string, deps: Deps = {}): Promise<QuickStart> {
  const link = normalizeLink(input.link);
  const notes = input.notes.trim().slice(0, 2000);
  if (!link && notes.length < 10) throw new QuickStartError("Paste your product link, or describe your product in a sentence or two.");

  let page: Page | null = null;
  if (link) {
    try {
      page = await (deps.read ?? readPage)(link);
    } catch (err) {
      // With a note, Claude can still fill it in from that alone.
      if (notes.length < 10) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new QuickStartError(`Claude couldn't read that page. ${reason} Add a sentence or two about your product in the note and try again.`);
      }
    }
  }

  const channels = INTEGRATION_IDS.filter(isChannel) as unknown as [IntegrationId, ...IntegrationId[]];
  const schema = z.object({
    name: z.string().describe("Short launch name, under 60 characters."),
    type: z.enum(LAUNCH_TYPES),
    product: z.string().describe("One or two sentences on what the product does, using only facts from the product page or the notes."),
    audience: z.string().describe("Who it is for, from the product page or the notes."),
    goal: z.string().describe("What counts as a good launch. Use the person's goal if given, otherwise a sensible one."),
    goalTarget: z.number().int().nullable().describe("The number in the goal, if there is one."),
    launchDate: z.string().describe("YYYY-MM-DD. If no date is given, use two weeks from today. For a growth push, the day it starts, usually today."),
    link: z.string().describe("The URL people should visit, if one was given. Otherwise empty."),
    channels: z.array(z.enum(channels)).describe("The tools that fit this launch and audience."),
  });
  const prompt = [
    `Today is ${today}.`,
    `Tools available:\n${channels.map((c) => `- ${c}: ${CATALOG[c].name} (${CATALOG[c].category})`).join("\n")}`,
    page ? `Product page (${page.url}):\nTitle: ${page.title}\nDescription: ${page.description}\n\n${page.text.slice(0, 6000)}` : "",
    notes ? `Notes from the person:\n${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const out = await (deps.ask ?? askStructured)({
    workspaceId,
    system:
      "You are Claude inside Ignita. Fill in a launch setup from the person's product page and notes. If the product is already live and they want more users rather than a launch, use the growth type. Use only facts from the product page and the notes; leave out anything you would have to invent. Do not use em dashes.",
    prompt,
    schema,
    maxTokens: 8_000,
    effort: "low",
    purpose: "plan",
  });
  return {
    ...out,
    launchDate: isDate(out.launchDate) && out.launchDate >= today ? out.launchDate : out.type === "growth" ? today : addDays(today, 14),
    link: link || (/^https?:\/\//.test(out.link) ? out.link : ""),
    channels: [...new Set(out.channels)],
  };
}
