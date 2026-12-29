import { z } from "zod";
import { askStructured, type WebResult } from "../agent/claude";
import { cleanLink } from "./paste";
import { LEAVE_OUT, postedDate, recent, saysIt, WEB_MAX_AGE_DAYS, whoRules } from "./pick";
import { dateInLink, isPostOn, pageAge, PLACES, type PlaceId } from "./places";
import { launchLines, type FindLaunch, type SearchPlan } from "./search-plan";
import type { Post, Searcher } from "./sources";

/**
 * Looks through one site with Claude's web search, limited to that site. The
 * fast model only gathers posts here. Who really needs the product is judged
 * later, together with the posts read from the networks. A link counts only when
 * the search itself returned it, so an invented one can never get through.
 */

/** Searches on one site. Each costs one cent. */
export const PLACE_SEARCHES = 3;
/** Posts taken from one site, so a busy one does not drown the rest. */
const PLACE_POSTS = 8;

const postsSchema = z.object({
  posts: z
    .array(
      z.object({
        link: z.string().describe("The exact link of the post or thread your search returned."),
        author: z.string().describe("The name or username of the person who wrote the words. An empty string when it is not shown."),
        words: z.string().describe("What that person wrote about their own situation, copied exactly from the result, one to four sentences."),
        posted: z.string().describe("The day they wrote it, as YYYY-MM-DD, only when the result shows it. Otherwise an empty string."),
      }),
    )
    .describe(`Up to ${PLACE_POSTS}, clearest need first. An empty list when nobody fits.`),
});

const key = (link: string) => cleanLink(link)?.toLowerCase() ?? "";

export function placeSearcher(place: PlaceId, about: { workspaceId: string; launch: FindLaunch; plan: Pick<SearchPlan, "seeking" | "sign">; now: Date; ask?: typeof askStructured }): Searcher {
  const { name, domain } = PLACES[place];
  const { launch, plan, now } = about;
  return {
    source: place,
    freshDays: WEB_MAX_AGE_DAYS,
    search: async ({ phrases }) => {
      const results = new Map<string, WebResult>();
      const month = now.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
      const out = await (about.ask ?? askStructured)({
        workspaceId: about.workspaceId,
        charge: false,
        feature: "find_people",
        purpose: "draft",
        system: [
          `You look through ${name} for people who would want one product right now. Your web search only returns pages from ${name}.`,
          ...whoRules(plan.seeking),
          `Search ${PLACE_SEARCHES} times with different words. Use the words these people write about their own situation, never the kind of product.`,
          `Write at least one search with "${month}" added, because that brings up newer posts.`,
          "Take only posts where someone tells their own problem or asks for help. A shop, an ad, an article, a list or a profile page is never one.",
          "Copy their words exactly. Never invent posts, links, names or dates.",
          ...LEAVE_OUT,
        ].join("\n"),
        prompt: [
          ...launchLines(launch),
          `Today is ${now.toISOString().slice(0, 10)}. Leave out anything written more than a year ago.`,
          ...(plan.sign ? [`What someone who needs it is going through: ${plan.sign}`] : []),
          ...(phrases.length ? [`Words they write: ${phrases.join(", ")}`] : []),
        ].join("\n"),
        schema: postsSchema,
        maxTokens: 8_000,
        webSearch: { maxUses: PLACE_SEARCHES, domains: [domain] },
        onSearch: (r) => void results.set(key(r.url), r),
      });
      return out.posts.slice(0, PLACE_POSTS).flatMap((p): Post[] => {
        const seen = results.get(key(p.link));
        const words = p.words.replace(/\s+/g, " ").trim();
        if (!seen || !words || !isPostOn(place, seen.url)) return [];
        const postedAt = dateInLink(seen.url) ?? postedDate(p.posted, now);
        // A page nobody touched for a year holds nothing newer than that.
        if (!postedAt && !recent(pageAge(seen.pageAge, now), now)) return [];
        const author = p.author.trim();
        return [{ source: place, author, handle: author || seen.url, link: cleanLink(seen.url)!, text: words, postedAt, unchecked: !saysIt(seen.title, words) }];
      });
    },
  };
}
