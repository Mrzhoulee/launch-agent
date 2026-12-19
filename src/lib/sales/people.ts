import { eq } from "drizzle-orm";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { assertClaude, claude, explainClaudeError } from "../agent/claude";
import { productFacts } from "../agent/product";
import { chargeClaude, refundClaude } from "../billing/usage";
import { claudeModel } from "../config";
import type { Db } from "../db";
import { prospects, type Launch, type ProspectRow, type Workspace } from "../db/schema";
import type { SalesChannel } from "../types";
import { createProspect, SalesError } from "./index";

/**
 * Find people for me: Claude searches the web for people who just posted
 * about the problem a product solves, and Ignita adds the best of them to
 * Sales with a first message written. Nothing is sent.
 *
 * Claude only sees what the searches return, and a person is kept only when
 * their post's address came back from a search, so nobody is made up.
 */

export const PEOPLE_PER_RUN = 5;
/** LinkedIn gets its own search, and up to this many of the people found come from it. */
const LINKEDIN_FIRST = 3;
const MAX_AGE_DAYS = 90;
const DAY = 86_400_000;

export type FoundWhere = "linkedin" | "x" | "reddit" | "hn" | "bluesky" | "web";

export const WHERE_NAME: Record<FoundWhere, string> = {
  linkedin: "LinkedIn",
  x: "X",
  reddit: "Reddit",
  hn: "Hacker News",
  bluesky: "Bluesky",
  web: "the web",
};

export type FoundPerson = { name: string; url: string; where: FoundWhere; channel: SalesChannel; posted: string; said: string; why: string };

/** What one web search run gave back: Claude's answer and every address the searches returned. */
export type SearchRun = { text: string; results: { url: string; pageAge: string | null }[] };

const personSchema = z.object({
  name: z.string(),
  url: z.string(),
  posted: z.string().optional().default(""),
  said: z.string(),
  why: z.string().optional().default(""),
});

/** Reads the JSON Claude puts between <people> tags. Anything unreadable is dropped. */
export function parsePeople(text: string): z.infer<typeof personSchema>[] {
  const inside = text.match(/<people>([\s\S]*?)<\/people>/i)?.[1] ?? text;
  const json = inside.replace(/```(?:json)?/gi, "").trim();
  const start = json.indexOf("{");
  const end = json.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json.slice(start, end + 1));
  } catch {
    return [];
  }
  const list = (raw as { people?: unknown })?.people;
  if (!Array.isArray(list)) return [];
  return list.flatMap((p) => {
    const ok = personSchema.safeParse(p);
    return ok.success ? [ok.data] : [];
  });
}

/** Share and tracking bits that change from link to link without changing the post. */
const TRACKING = /^(utm_.*|ref|ref_src|s|t|si|trk.*|trackingid|lipi|rcm|fbclid|gclid)$/i;

/** One address in a form that matches however a site or Claude wrote it. Keeps what picks the post, like Hacker News's ?id=. */
export function urlKey(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|old)\./, "").replace(/^twitter\.com$/, "x.com");
    const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
    const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
    return `${host}${u.pathname.replace(/\/+$/, "").toLowerCase()}${query}`;
  } catch {
    return null;
  }
}

export function whereOf(url: string): FoundWhere {
  const host = (urlKey(url) ?? "").split("/")[0] ?? "";
  if (/(^|\.)linkedin\.com$/.test(host)) return "linkedin";
  if (host === "x.com") return "x";
  if (/(^|\.)reddit\.com$/.test(host)) return "reddit";
  if (host === "news.ycombinator.com") return "hn";
  if (host === "bsky.app") return "bluesky";
  return "web";
}

/** LinkedIn and X people get a DM on that site. Everyone else gets the Other channel. */
export function channelFor(where: FoundWhere): SalesChannel {
  return where === "linkedin" ? "linkedin" : where === "x" ? "x" : "other";
}

function plain(text: string, max: number): string {
  return text.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Words Claude uses when it describes someone instead of naming them. */
const NOT_A_NAME = /not shown|not visible|unknown|anonymous|unnamed|no name|author of|poster of|the author|someone|\buser\b/i;

/** Their name or handle as the post shows it, or null when Claude could only describe them. */
export function cleanName(raw: string): string | null {
  const name = plain(raw, 120).replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (!name || name.split(/\s+/).length > 5 || NOT_A_NAME.test(name)) return null;
  return name;
}

/**
 * Keeps only real, fresh, new people: their post's address must be one the
 * searches returned, it must not be older than the limit when the search says
 * how old it is, and they must not already be in Sales.
 */
export function keepReal(
  candidates: z.infer<typeof personSchema>[],
  results: SearchRun["results"],
  skip: string[],
  opts: { now?: Date; max?: number } = {},
): FoundPerson[] {
  const now = opts.now ?? new Date();
  const seen = new Map<string, string | null>();
  for (const r of results) {
    const key = urlKey(r.url);
    if (key && !seen.has(key)) seen.set(key, r.pageAge);
  }
  const taken = new Set(skip.map(urlKey).filter((k): k is string => Boolean(k)));
  const out: FoundPerson[] = [];
  for (const c of candidates) {
    const key = urlKey(c.url);
    if (!key || !seen.has(key) || taken.has(key)) continue;
    const age = seen.get(key);
    const when = age ? Date.parse(age) : NaN;
    if (!Number.isNaN(when) && now.getTime() - when > MAX_AGE_DAYS * DAY) continue;
    const name = cleanName(c.name);
    const said = plain(c.said, 600);
    const where = whereOf(c.url);
    // LinkedIn and X pages cannot be read, so a person there needs a name now. Elsewhere Claude reads the post and finds it.
    if ((!name && (where === "linkedin" || where === "x")) || said.length < 20) continue;
    taken.add(key);
    out.push({ name: name ?? "", url: c.url.trim(), where, channel: channelFor(where), posted: plain(c.posted, 60), said, why: plain(c.why, 300) });
    if (out.length === (opts.max ?? PEOPLE_PER_RUN)) break;
  }
  return out;
}

type Place = "linkedin" | "elsewhere";

const WHERE_TO_LOOK: Record<Place, string> = {
  linkedin:
    "Search LinkedIn posts only. Use the words people really write on LinkedIn about this problem, like a founder sharing a struggle or asking their network for a tool or advice.",
  elsewhere: "Search Reddit, Hacker News, Indie Hackers, Bluesky, X and personal blogs. Skip LinkedIn, another search covers it.",
};

function system(workspace: Pick<Workspace, "name">, place: Place, max: number): string {
  return [
    `You are Claude, finding real people for ${workspace.name} to start sales conversations with.`,
    "Use web search to find individual people who recently posted, in public, about the problem this product solves: asking for a tool or advice, complaining about what they use now or about doing it by hand, or announcing something that creates the need, like a launch or a new role.",
    WHERE_TO_LOOK[place],
    "Pick people, not companies, brands, recruiters, job ads, news articles, lists of tools, or anyone selling something that competes with this product.",
    "Only pick someone when the post shows their name or handle. If you cannot see who wrote a post, skip it.",
    `Prefer posts from the last 30 days and never pick one older than ${MAX_AGE_DAYS} days.`,
    "Only pick a post you saw in a search result. Copy its address exactly as the search result gave it. Never guess an address or build one.",
    `Return up to ${max} people, best fit first. For each: their name or handle exactly as the post shows it, the post's address, when they posted, what they said in one or two plain sentences, and one sentence on why they fit.`,
    'Reply with only a JSON object between <people> and </people>, shaped like {"people":[{"name":"","url":"","posted":"","said":"","why":""}]}. If you found nobody, reply <people>{"people":[]}</people>.',
    "Write in plain words. Do not use em dashes or en dashes.",
  ].join("\n");
}

function prompt(launch: Pick<Launch, "name" | "product" | "audience" | "productBrief">, skip: string[], now: Date): string {
  return [
    `Product: ${launch.name}. ${launch.product}`,
    `Who it is for: ${launch.audience}`,
    ...productFacts(launch),
    `Today is ${now.toISOString().slice(0, 10)}.`,
    skip.length ? `Already in Sales, so skip them: ${skip.slice(0, 40).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export type SearchOptions = { onlyDomains?: string[]; skipDomains?: string[]; maxSearches: number };

/** Runs Claude with web search and gathers its answer and every search result address. Counts as one Claude action. */
export async function searchWithClaude(workspaceId: string, systemText: string, promptText: string, opts: SearchOptions): Promise<SearchRun> {
  assertClaude();
  await chargeClaude(workspaceId);
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: promptText }];
  const results: SearchRun["results"] = [];
  let text = "";
  try {
    // A long search can pause partway. Sending its work back lets it finish.
    for (let turn = 0; turn < 3; turn++) {
      const res = await claude()
        .messages.stream({
          model: claudeModel(),
          max_tokens: 8_000,
          system: systemText,
          messages,
          tools: [
            {
              type: "web_search_20250305",
              name: "web_search",
              max_uses: opts.maxSearches,
              ...(opts.onlyDomains ? { allowed_domains: opts.onlyDomains } : {}),
              ...(opts.skipDomains ? { blocked_domains: opts.skipDomains } : {}),
            },
          ],
        })
        .finalMessage();
      for (const block of res.content) {
        if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
          for (const r of block.content) results.push({ url: r.url, pageAge: r.page_age ?? null });
        }
        if (block.type === "text") text += block.text;
      }
      if (res.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: res.content });
    }
  } catch (err) {
    await refundClaude(workspaceId).catch(() => undefined);
    throw explainClaudeError(err);
  }
  return { text, results };
}

type Deps = { search?: typeof searchWithClaude; add?: typeof createProspect; now?: Date };

/** Searches for people who need the product right now and adds the best to Sales, each with a first message. */
export async function findPeopleFor(db: Db, workspace: Workspace, launch: Launch, deps: Deps = {}): Promise<{ added: ProspectRow[]; failed: number }> {
  const now = deps.now ?? new Date();
  const existing = await db
    .select({ link: prospects.link, name: prospects.name })
    .from(prospects)
    .where(eq(prospects.workspaceId, workspace.id));
  const skip = existing.map((p) => p.link).filter(Boolean);

  // LinkedIn gets a search of its own, so its people are never crowded out. Both run at once.
  const search = deps.search ?? searchWithClaude;
  const ask = prompt(launch, skip, now);
  const [onLinkedIn, elsewhere] = await Promise.allSettled([
    search(workspace.id, system(workspace, "linkedin", PEOPLE_PER_RUN), ask, { onlyDomains: ["linkedin.com"], maxSearches: 4 }),
    search(workspace.id, system(workspace, "elsewhere", PEOPLE_PER_RUN + 2), ask, { skipDomains: ["linkedin.com"], maxSearches: 5 }),
  ]);
  if (onLinkedIn.status === "rejected" && elsewhere.status === "rejected") throw onLinkedIn.reason;

  const fromLinkedIn = onLinkedIn.status === "fulfilled" ? keepReal(parsePeople(onLinkedIn.value.text), onLinkedIn.value.results, skip, { now }) : [];
  const taken = [...skip, ...fromLinkedIn.map((p) => p.url)];
  const fromElsewhere = elsewhere.status === "fulfilled" ? keepReal(parsePeople(elsewhere.value.text), elsewhere.value.results, taken, { now }) : [];
  const first = fromLinkedIn.slice(0, LINKEDIN_FIRST);
  const people = [...first, ...fromElsewhere, ...fromLinkedIn.slice(LINKEDIN_FIRST)].slice(0, PEOPLE_PER_RUN);
  if (!people.length) throw new SalesError("Claude did not find anyone who posted about this recently. Try again later, or add someone yourself above.");

  const add = deps.add ?? createProspect;
  const settled = await Promise.allSettled(
    people.map((p) =>
      add(db, workspace, {
        launchId: launch.id,
        name: p.name,
        email: "",
        link: p.url,
        channel: p.channel,
        notes: [
          `Ignita found this post on ${WHERE_NAME[p.where]}${p.posted ? `, posted ${p.posted}` : ""}. They said: ${p.said}`,
          p.why ? `Why they fit: ${p.why}` : "",
          `Their post: ${p.url}`,
        ]
          .filter(Boolean)
          .join("\n"),
      }),
    ),
  );
  const added = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (!added.length) {
    const first = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    throw first?.reason instanceof Error ? first.reason : new SalesError("Claude found people but could not write their messages. Try again.");
  }
  return { added, failed: settled.length - added.length };
}
