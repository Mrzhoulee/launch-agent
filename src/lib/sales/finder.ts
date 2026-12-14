import { z } from "zod";
import { askStructured } from "../agent/claude";
import { productFacts } from "../agent/product";
import type { Launch, Workspace } from "../db/schema";
import { SEARCH_SPOTS, type PeopleSearch, type SearchSpot } from "../types";

/**
 * Where to find people to message: ready searches that surface people who
 * have the problem right now, like someone asking for a tool or complaining
 * about the one they use. Each opens the site's own search, so it costs nothing
 * and needs no access to the site's data.
 */

export const SPOT_NAME: Record<SearchSpot, string> = {
  x: "X",
  linkedin: "LinkedIn",
  hn: "Hacker News",
  bluesky: "Bluesky",
  reddit: "Reddit",
  google: "Google",
};

export function searchUrl(where: SearchSpot, query: string): string {
  const q = encodeURIComponent(query.trim());
  switch (where) {
    case "x":
      return `https://x.com/search?q=${q}&f=live`;
    case "linkedin":
      return `https://www.linkedin.com/search/results/content/?keywords=${q}&sortBy=%22date_posted%22`;
    case "hn":
      return `https://hn.algolia.com/?dateRange=pastMonth&page=0&prefix=false&query=${q}&sort=byDate&type=all`;
    case "bluesky":
      return `https://bsky.app/search?q=${q}`;
    case "reddit":
      return `https://www.reddit.com/search/?q=${q}&sort=new`;
    case "google":
      return `https://www.google.com/search?q=${q}`;
  }
}

const finderSchema = z.object({
  searches: z
    .array(
      z.object({
        where: z.enum(SEARCH_SPOTS),
        title: z.string().describe("Who this finds, in a few words, like: Founders asking for launch help."),
        why: z.string().describe("One sentence on why these people are likely to want the product now."),
        query: z.string().describe("The exact text to type into that site's search box. Short. Quotes around exact phrases."),
      }),
    )
    .describe("Four to six searches, spread across sites."),
});

type RawSearch = z.infer<typeof finderSchema>["searches"][number];

export function cleanSearches(raw: RawSearch[]): PeopleSearch[] {
  const seen = new Set<string>();
  const out: PeopleSearch[] = [];
  for (const s of raw) {
    const query = s.query.trim().slice(0, 200);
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
  launch: Pick<Launch, "name" | "product" | "audience" | "productBrief">,
  ask: typeof askStructured = askStructured,
): Promise<PeopleSearch[]> {
  const out = await ask({
    workspaceId: workspace.id,
    system: [
      `You are Claude, helping ${workspace.name} find people to start sales conversations with.`,
      "Suggest searches that find people who have the problem right now: people asking for a tool or advice, complaining about a competitor or a manual process, or announcing something that creates the need, like a launch, a first hire or a funding round.",
      "B2B buyers are most active on X and LinkedIn, so lead with those. Add Hacker News, Bluesky, Reddit or Google only where the audience is there.",
      "Each query must work in that site's own search box: short, quotes around exact phrases, no site: operators except on Google.",
      "Write in plain words. Do not use em dashes or en dashes.",
    ].join("\n"),
    prompt: [`Product: ${launch.name}. ${launch.product}`, `Who it is for: ${launch.audience}`, ...productFacts(launch)].join("\n"),
    schema: finderSchema,
    maxTokens: 3_000,
    effort: "low",
    purpose: "draft",
  });
  return cleanSearches(out.searches);
}
