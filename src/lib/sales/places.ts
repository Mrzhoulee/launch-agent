/**
 * Sites Find people looks through with Claude's web search, one search for each
 * site. Their own posts are public on the web, but they have no search an app may
 * use. Each one here was tried with a real search on December 29, 2026.
 *
 * Not here: Reddit and Threads, which do not let Claude's web search in, and
 * Instagram and YouTube, where it only finds profiles and videos, never people
 * talking about themselves.
 */

type Place = {
  name: string;
  /** What the web search is limited to: a site, or one part of it. */
  domain: string;
  /** The path of one post on it. Profiles, topic pages and shops do not match. */
  post: RegExp;
  /** Who writes there, for Claude to choose from. */
  who: string;
};

export const PLACES = {
  facebook_groups: { name: "Facebook groups", domain: "facebook.com/groups", post: /^\/groups\/[^/]+\/(posts|permalink)\/\d+/, who: "public groups about every hobby, job, town and stage of life" },
  x_web: { name: "X", domain: "x.com", post: /^\/[^/]+\/status\/\d+/, who: "short posts by anyone, strong for tech, founders, work and daily life" },
  bluesky_web: { name: "Bluesky", domain: "bsky.app", post: /^\/profile\/[^/]+\/post\/\w+/, who: "short posts about daily life, art, science and tech" },
  linkedin: { name: "LinkedIn", domain: "linkedin.com/posts", post: /^\/posts\/.+/, who: "people writing about their job or company" },
  tiktok: { name: "TikTok", domain: "tiktok.com", post: /^\/@[^/]+\/video\/\d+/, who: "people filming their own life, strong for young adults" },
  quora: { name: "Quora", domain: "quora.com", post: /^\/(?!topic\/|profile\/|search|q\/)[^/]+/, who: "people asking questions about any part of life or work" },
  tumblr: { name: "Tumblr", domain: "tumblr.com", post: /\/\d{9,}/, who: "personal blogs, fandoms, art and writing" },
  lemmy: { name: "Lemmy", domain: "lemmy.world", post: /^\/(post|comment)\/\d+/, who: "communities like Reddit, strong for tech, privacy and daily life" },
  mumsnet: { name: "Mumsnet", domain: "mumsnet.com", post: /^\/talk\/[^/]+\/\d+/, who: "parents, mostly in the UK, on family, home, health, money and work" },
  student_room: { name: "The Student Room", domain: "thestudentroom.co.uk", post: /^\/showthread\.php\?(.*&)?t=\d+/, who: "university students, mostly in the UK" },
  indie_hackers: { name: "Indie Hackers", domain: "indiehackers.com", post: /^\/post\/.+/, who: "solo founders and people building a product" },
  product_hunt: { name: "Product Hunt", domain: "producthunt.com/p", post: /^\/p\/[^/]+\/.+/, who: "makers and founders talking about launches and tools" },
  shopify: { name: "Shopify Community", domain: "community.shopify.com", post: /^\/(t|c)\/.+\d/, who: "people who run an online store" },
  apple: { name: "Apple Community", domain: "discussions.apple.com", post: /^\/thread\/\d+/, who: "people with a problem on an iPhone, iPad, Mac or Apple Watch" },
  macrumors: { name: "MacRumors", domain: "forums.macrumors.com", post: /^\/threads\/.+/, who: "keen users of Apple devices and apps" },
  steam: { name: "Steam", domain: "steamcommunity.com", post: /\/discussions\/\d+\/\d+/, who: "people who play PC games" },
  nairaland: { name: "Nairaland", domain: "nairaland.com", post: /^\/\d+\/.+/, who: "people in Nigeria, on every topic" },
  pantip: { name: "Pantip", domain: "pantip.com", post: /^\/topic\/\d+/, who: "people in Thailand, writing in Thai, on every topic" },
  gutefrage: { name: "gutefrage", domain: "gutefrage.net", post: /^\/frage\/.+/, who: "people asking questions in German" },
  chiebukuro: { name: "Yahoo Chiebukuro", domain: "chiebukuro.yahoo.co.jp", post: /question_detail\/\w+/, who: "people asking questions in Japanese" },
  forocoches: { name: "Forocoches", domain: "forocoches.com", post: /showthread\.php\?(.*&)?t=\d+/, who: "people in Spain, writing in Spanish, on every topic" },
} as const satisfies Record<string, Place>;

export type PlaceId = keyof typeof PLACES;
export const PLACE_IDS = Object.keys(PLACES) as [PlaceId, ...PlaceId[]];

/** Most sites one run looks through. Each one costs a few web searches. */
export const MAX_PLACES = 8;

const START: Record<"people" | "businesses" | "both", PlaceId[]> = {
  people: ["facebook_groups", "x_web", "quora", "tiktok", "lemmy", "tumblr"],
  businesses: ["facebook_groups", "linkedin", "x_web", "indie_hackers", "product_hunt", "quora"],
  both: ["facebook_groups", "x_web", "linkedin", "quora", "indie_hackers", "lemmy"],
};

/** Facebook groups always, then what Claude chose for this product, without sites Ignita already reads directly. */
export function pickPlaces(chosen: readonly string[], seeking: keyof typeof START, direct: readonly string[] = []): PlaceId[] {
  const wanted = chosen.filter((c): c is PlaceId => c in PLACES);
  const skip = new Set<PlaceId>([...(direct.includes("x") ? (["x_web"] as const) : []), ...(direct.includes("bluesky") ? (["bluesky_web"] as const) : [])]);
  return [...new Set<PlaceId>(["facebook_groups", ...(wanted.length ? wanted : START[seeking])])].filter((p) => !skip.has(p)).slice(0, MAX_PLACES);
}

/** True when the link is one post on that site, not a profile, a topic page or another site. */
export function isPostOn(place: PlaceId, link: string): boolean {
  const { domain, post } = PLACES[place];
  try {
    const url = new URL(link);
    const host = url.hostname.toLowerCase();
    const site = domain.split("/")[0]!;
    return url.protocol === "https:" && (host === site || host.endsWith(`.${site}`)) && post.test(url.pathname + url.search);
  } catch {
    return false;
  }
}

const BSKY = "234567abcdefghijklmnopqrstuvwxyz";
/** Milliseconds between 1970 and the start of X's post numbers. */
const X_START = 1_288_834_974_657n;

/**
 * When a post was written, read from the number in its link. X, LinkedIn, TikTok
 * and Bluesky count time in that number, so it is exact and nobody has to be
 * trusted for it. Null on every other site.
 */
export function dateInLink(link: string): Date | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const on = (site: string) => host === site || host.endsWith(`.${site}`);
  let ms: number | null = null;
  if (on("x.com") || on("twitter.com")) {
    const id = url.pathname.match(/\/status\/(\d{15,20})/)?.[1];
    if (id) ms = Number((BigInt(id) >> 22n) + X_START);
  } else if (on("linkedin.com")) {
    const id = url.pathname.match(/(?:activity|share|ugcPost)[-:](\d{18,20})/)?.[1];
    if (id) ms = Number(BigInt(id) >> 22n);
  } else if (on("tiktok.com")) {
    const id = url.pathname.match(/\/video\/(\d{18,20})/)?.[1];
    if (id) ms = Number(BigInt(id) >> 32n) * 1000;
  } else if (on("bsky.app")) {
    const id = url.pathname.match(/\/post\/([2-7a-z]{13})$/)?.[1];
    if (id) ms = Number([...id].reduce((n, c) => n * 32n + BigInt(BSKY.indexOf(c)), 0n) >> 10n) / 1000;
  }
  // Anything before 2006 or in the far future is a number that means something else.
  return ms !== null && ms > 1_136_073_600_000 && ms < 4_102_444_800_000 ? new Date(ms) : null;
}

/** The day a web search says a page last changed, like "April 30, 2025" or "3 days ago". Null when it says nothing clear. */
export function pageAge(raw: string | null | undefined, now: Date): Date | null {
  const text = raw?.trim();
  if (!text) return null;
  const ago = text.match(/^(\d+|an?)\s+(minute|hour|day|week|month|year)s?\s+ago$/i);
  if (ago) {
    const n = /^an?$/i.test(ago[1]!) ? 1 : Number(ago[1]);
    const days = { minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 }[ago[2]!.toLowerCase() as "day"];
    return new Date(now.getTime() - n * days * 86_400_000);
  }
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : new Date(at);
}
