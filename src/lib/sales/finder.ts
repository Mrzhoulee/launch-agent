import { z } from "zod";
import { askStructured } from "../agent/claude";
import { productFacts } from "../agent/product";
import type { Launch, Workspace } from "../db/schema";
import { SEARCH_SPOTS, type PeopleSearch, type SalesTarget, type SearchSpot } from "../types";
import type { SearchPlan, Seeking } from "./search-plan";
import { targetLines } from "./target";

/**
 * Where to find people to message: ready searches that surface people who
 * have the problem right now, like someone asking for a tool or complaining
 * about the one they use. Each opens the site's own search, so it costs nothing
 * and needs no access to the site's data.
 */

export const SPOT_NAME: Record<SearchSpot, string> = {
  x: "X",
  linkedin: "LinkedIn",
  facebook: "Facebook posts",
  facebook_groups: "Facebook groups",
  threads: "Threads",
  youtube: "YouTube",
  instagram: "Instagram",
  hn: "Hacker News",
  bluesky: "Bluesky",
  reddit: "Reddit",
  google: "Google",
  shopee: "Shopee",
  lazada: "Lazada",
  tiktok: "TikTok",
};

export function searchUrl(where: SearchSpot, query: string): string {
  const q = encodeURIComponent(query.trim());
  switch (where) {
    case "x":
      return `https://x.com/search?q=${q}&f=live`;
    case "linkedin":
      return `https://www.linkedin.com/search/results/content/?keywords=${q}&sortBy=%22date_posted%22`;
    case "facebook":
      return `https://www.facebook.com/search/posts?q=${q}`;
    case "facebook_groups":
      return `https://www.facebook.com/search/groups?q=${q}`;
    case "threads":
      return `https://www.threads.com/search?q=${q}&serp_type=default`;
    case "youtube":
      return `https://www.youtube.com/results?search_query=${q}`;
    case "instagram":
      return `https://www.instagram.com/explore/search/keyword/?q=${q}`;
    case "hn":
      return `https://hn.algolia.com/?dateRange=pastMonth&page=0&prefix=false&query=${q}&sort=byDate&type=all`;
    case "bluesky":
      return `https://bsky.app/search?q=${q}`;
    case "reddit":
      return `https://www.reddit.com/search/?q=${q}&sort=new`;
    case "google":
      return `https://www.google.com/search?q=${q}`;
    case "shopee":
      return `https://shopee.co.th/search?keyword=${q}`;
    case "lazada":
      return `https://www.lazada.co.th/catalog/?q=${q}`;
    case "tiktok":
      return `https://www.tiktok.com/search?q=${q}`;
  }
}

const finderSchema = z.object({
  searches: z
    .array(
      z.object({
        where: z.enum(SEARCH_SPOTS),
        title: z.string().describe("Who this finds, in a few words, like: Founders asking for launch help."),
        why: z.string().describe("One sentence on why these people are likely to want the product now."),
        query: z.string().describe("The exact text to type into that site's search box. Short, with at most one phrase in quotes."),
      }),
    )
    .describe("Four to six searches, spread across sites."),
});

type RawSearch = z.infer<typeof finderSchema>["searches"][number];

/** Two exact phrases in one search usually find nobody, so only the first stays in quotes. One word quotes stay. */
function onePhrase(query: string): string {
  let kept = false;
  return query.replace(/"([^"]+)"/g, (whole: string, inner: string) => {
    if (!/\s/.test(inner.trim())) return whole;
    if (!kept) {
      kept = true;
      return whole;
    }
    return inner.trim();
  });
}

/** Sites of short posts, where every word of a search has to be in one post. */
const SHORT_POSTS: readonly SearchSpot[] = ["x", "bluesky", "threads"];
const SHORT_MAX_WORDS = 3;

/**
 * Keeps the quoted phrase and as many plain words as fit in three words, in order.
 * Words with a minus only filter results out, so they stay and do not count.
 */
function fewWords(query: string, max = SHORT_MAX_WORDS): string {
  const parts = query.match(/-?"[^"]*"|\S+/g) ?? [];
  const size = (p: string) => p.replace(/"/g, " ").trim().split(/\s+/).filter(Boolean).length;
  const phrase = parts.find((p) => p.startsWith('"') && size(p) > 1);
  let room = Math.max(0, max - (phrase ? size(phrase) : 0));
  return parts
    .filter((p) => {
      if (p === phrase || p.startsWith("-")) return true;
      if (room === 0) return false;
      room -= 1;
      return true;
    })
    .join(" ");
}

/** Search boxes where quotes and minus words find nothing, so only a few plain words work. */
const PLAIN_WORDS: readonly SearchSpot[] = ["shopee", "lazada", "tiktok", "instagram", "facebook_groups"];

const PLAIN_MAX_WORDS = 5;

function plainWords(query: string, where: SearchSpot): string {
  const plain = query
    .replace(/"/g, " ")
    .split(/\s+/)
    .filter((w) => w && !w.startsWith("-"))
    .join(" ");
  // Shop names and products are short. A video, a group or a post is found by a few more words.
  return fewWords(plain, where === "shopee" || where === "lazada" ? SHORT_MAX_WORDS : PLAIN_MAX_WORDS);
}

export function cleanSearches(raw: RawSearch[]): PeopleSearch[] {
  const seen = new Set<string>();
  const out: PeopleSearch[] = [];
  for (const s of raw) {
    const one = onePhrase(s.query.trim());
    const query = (PLAIN_WORDS.includes(s.where) ? plainWords(one, s.where) : SHORT_POSTS.includes(s.where) ? fewWords(one) : one).slice(0, 200);
    const key = `${s.where}:${query.toLowerCase()}`;
    if (!query || seen.has(key) || !(SEARCH_SPOTS as readonly string[]).includes(s.where)) continue;
    seen.add(key);
    out.push({
      where: s.where,
      title: s.title.replace(/\s*[—–]\s*/g, ", ").trim().slice(0, 120),
      why: s.why.replace(/\s*[—–]\s*/g, ", ").trim().slice(0, 240),
      query,
      url: searchUrl(s.where, query),
    });
    if (out.length === 6) break;
  }
  return out;
}

export async function suggestSearches(
  workspace: Pick<Workspace, "id" | "name">,
  launch: Pick<Launch, "name" | "product" | "audience" | "productBrief"> & { salesTarget?: SalesTarget | null },
  ask: typeof askStructured = askStructured,
): Promise<PeopleSearch[]> {
  const out = await ask({
    workspaceId: workspace.id,
    feature: "find_people",
    system: [
      `You are Claude, helping ${workspace.name} find people to start sales conversations with.`,
      "Suggest searches that find people who have the problem right now: people telling what happened to them, asking for a tool or advice, complaining about a competitor or a manual process, or announcing something that creates the need, like a launch or a first hire.",
      "First decide who uses the product. When people use it in their own life, like an app, a game or a habit, lead with Facebook groups, Facebook posts, X, Reddit, TikTok and Threads, and never search for businesses. When companies buy it, lead with X and LinkedIn. Add the other sites only where the audience is there.",
      "Search with the words those people type about their own life or work, never with the kind of product. \"slept through my alarm\" finds people. \"best alarm app\" finds articles and sellers.",
      "On Facebook groups search for the name such a group would have, in two or three plain words. On TikTok, YouTube and Instagram the comments under the videos are where the people are, so search for videos about the problem.",
      "Each query must work in that site's own search box, with no site: operators except on Google.",
      "Keep each query short: at most one exact phrase in quotes, made of words people really write about the problem. Two quoted phrases in one query usually find nobody.",
      "Write each query in the language those people post in.",
      "Shopee and Lazada here are the Thai sites. Use them only when the buyers sell online in Thailand, like shop owners on those marketplaces. Search there in Thai for the products those sellers carry, in one to three words with no quotes, so the results show their shops. For those sellers do the same on TikTok.",
      "On X, Bluesky and Threads use three words at most in total, counting the words in quotes, because every word has to be in one short post. Put the most telling words first, like: \"side projects\" juggling.",
      "Write in plain words. Do not use em dashes or en dashes.",
    ].join("\n"),
    prompt: [`Product: ${launch.name}. ${launch.product}`, `Who it is for: ${launch.audience}`, ...productFacts(launch), ...(launch.salesTarget ? targetLines(launch.salesTarget) : [])].join("\n"),
    schema: finderSchema,
    maxTokens: 3_000,
    effort: "low",
    purpose: "draft",
  });
  return cleanSearches(out.searches);
}

const OPENERS: Record<Seeking, SearchSpot[]> = {
  people: ["facebook_groups", "facebook", "reddit", "x", "tiktok", "threads"],
  businesses: ["linkedin", "x", "facebook_groups", "reddit"],
  both: ["facebook_groups", "x", "reddit", "linkedin", "facebook", "tiktok"],
};

const WHY_OPEN: Partial<Record<SearchSpot, string>> = {
  tiktok: "Open a video and read the comments. People tell their own story there.",
};

/** Ready searches made from the words Claude worked out for a search, so they take no extra action. */
export function searchesFromPlan(plan: Pick<SearchPlan, "seeking" | "phrases" | "topics">): PeopleSearch[] {
  const { phrases, topics } = plan;
  if (!phrases.length) return [];
  return cleanSearches(
    OPENERS[plan.seeking].flatMap((where, i): RawSearch[] => {
      const phrase = phrases[i % phrases.length]!;
      const query = where === "facebook_groups" ? topics[0] : PLAIN_WORDS.includes(where) || where === "facebook" ? phrase : `"${phrase}"`;
      if (!query) return [];
      return [{ where, title: where === "facebook_groups" ? `Groups for ${query}` : `People writing: ${phrase}`, why: where === "facebook_groups" ? `Open a group and search inside it for: ${phrases[0]}. Then copy the posts and paste them below.` : (WHY_OPEN[where] ?? "Their own words. Copy the ones that fit and paste them below."), query }];
    }),
  );
}
