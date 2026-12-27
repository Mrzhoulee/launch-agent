import { z } from "zod";
import { askStructured } from "../agent/claude";
import type { ProductBrief, SalesChannel } from "../types";
import type { NewProspect } from "./index";

/** Most people one run adds to Sales. */
export const FIND_LIMIT = 10;
const MAX_SEARCHES = 8;

export type FoundPerson = { name: string; link: string; where: string; why: string; email: string };

/** Descriptions Claude sometimes writes where a name goes, like "Author of the post about...". */
const DESCRIPTION = /^(the |a |an )?(author|founder|creator|maker|owner|poster|user|seller|person)s? (of|who|behind)\b|^someone\b|not shown|unknown|anonymous/i;

/** A name to greet someone by: no notes in brackets, and nothing that reads as a description. */
export function cleanName(raw: string): string {
  const name = raw.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 60 || DESCRIPTION.test(name)) return "";
  return name;
}

const foundSchema = z.object({
  people: z
    .array(
      z.object({
        name: z
          .string()
          .describe("The person's or business's name as their page shows it, or their username. Never a description of them. An empty string when no name or username is shown."),
        link: z.string().describe("The exact link of the page your search returned for them: their post, profile, site or shop."),
        where: z.string().describe("The site you found them on, like LinkedIn, Reddit, Shopee or their own website."),
        why: z.string().describe("One or two sentences with one specific true detail from that page, like what they posted or what they sell, and why the product fits."),
        email: z.string().describe("A public email address shown on their own page, or an empty string."),
      }),
    )
    .describe(`Up to ${FIND_LIMIT} people or businesses.`),
});

/** The same page written two ways gives the same key; anything that is not an http or https link gives null. */
function linkKey(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href.replace(/\/$/, "").toLowerCase();
  } catch {
    return null;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The address in lowercase, or an empty string when it is not one. */
export function usableAddress(raw: string): string {
  const email = raw.trim().toLowerCase();
  return EMAIL.test(email) ? email : "";
}

/** Claude searches the web for people who fit the launch. People whose links are in known are skipped. */
export async function findPeople(
  workspace: { id: string },
  launch: { name: string; product: string; audience: string; productBrief: ProductBrief | null },
  known: string[],
  ask: typeof askStructured = askStructured,
): Promise<FoundPerson[]> {
  const brief = launch.productBrief;
  const out = await ask({
    workspaceId: workspace.id,
    feature: "find_people",
    system: [
      "You find real people and businesses who would want this product now, using web search.",
      "Search the public web: LinkedIn posts and profiles, Reddit, forums, company websites and online shops.",
      `Find up to ${FIND_LIMIT} that clearly fit the audience. Put people who recently posted about the problem the product solves first, then businesses that match the audience.`,
      "Every one must come from a page your search returned. Give that page's link exactly. Never invent people, links, quotes or emails.",
      "Give an email only when it appears on their own page in the results. Otherwise leave it empty.",
      "For why, write one or two sentences with one specific true detail from that page, like what they posted or what they sell.",
      "Skip anyone whose link is in the known list.",
      "Write in plain words. Do not use em dashes or en dashes.",
    ].join("\n"),
    prompt: [
      `Product: ${launch.name}`,
      `What it is: ${launch.product}`,
      `Who it is for: ${launch.audience}`,
      ...(brief ? [`What their site says: ${brief.summary} ${brief.whoItsFor}`] : []),
      "",
      "Known people, skip these links:",
      known.slice(0, 200).join("\n") || "None yet.",
    ].join("\n"),
    schema: foundSchema,
    maxTokens: 8000,
    webSearch: { maxUses: MAX_SEARCHES },
  });

  const seen = new Set(known.map(linkKey).filter((k): k is string => Boolean(k)));
  const people: FoundPerson[] = [];
  for (const p of out.people) {
    const key = linkKey(p.link);
    const why = p.why.trim();
    if (!key || seen.has(key) || !why) continue;
    seen.add(key);
    people.push({ name: cleanName(p.name), link: p.link.trim(), where: p.where.trim().slice(0, 60), why: why.slice(0, 600), email: usableAddress(p.email) });
    if (people.length === FIND_LIMIT) break;
  }
  return people;
}

/** Email when Claude found one, otherwise the site the link is on. */
export function channelFor(person: Pick<FoundPerson, "email" | "link">): SalesChannel {
  if (person.email) return "email";
  let host = "";
  try {
    host = new URL(person.link).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "other";
  }
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) return "linkedin";
  if (["x.com", "twitter.com"].includes(host) || host.endsWith(".x.com") || host.endsWith(".twitter.com")) return "x";
  return "other";
}

/** Adds each person through the normal add person flow, three at a time. One failure does not stop the rest. */
export async function addFound(launchId: string, people: FoundPerson[], add: (input: NewProspect) => Promise<unknown>): Promise<{ added: number; failed: number }> {
  let added = 0;
  let failed = 0;
  for (let i = 0; i < people.length; i += 3) {
    const results = await Promise.allSettled(
      people.slice(i, i + 3).map((p) => add({ launchId, name: p.name, email: p.email, link: p.link, channel: channelFor(p), notes: `${p.why} Found on ${p.where}.` })),
    );
    for (const r of results) {
      if (r.status === "fulfilled") added++;
      else failed++;
    }
  }
  return { added, failed };
}
