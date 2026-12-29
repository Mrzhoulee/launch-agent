import type { Db } from "../db";
import type { Connection, Workspace } from "../db/schema";
import { toolAllowed } from "../billing/usage";
import { requestJson, ToolError } from "../integrations/http";
import { mastodonServer, type MastodonSecrets } from "../integrations/mastodon";
import { freshToken, threadsSearchOn } from "../integrations/oauth";
import { blueskyHandle, blueskySession, type BlueskySession } from "../integrations/publish";
import type { ThreadsSecrets } from "../integrations/social";
import { htmlToText } from "../page-reader";
import { isConnected, listConnections, readSecrets } from "../store";
import type { IntegrationId } from "../types";
import { PLACES, type PlaceId } from "./places";

/**
 * Where Find people reads real posts: each network's own official search, with
 * the account the customer connected where one is needed. Every post comes back
 * with its author, link and date, so Ignita never has to trust a made up link.
 *
 * Facebook, LinkedIn, TikTok and most forums have no official search of what
 * people post. Their public pages are looked through with Claude's web search
 * instead, see places.ts. What no search reaches, like private groups, Reddit and
 * Instagram, the founder opens in the browser and pastes.
 */

/** Networks with a search of their own that Ignita may use. */
export type NetworkId = "x" | "threads" | "bluesky" | "mastodon" | "hacker_news";
export type PostSource = NetworkId | PlaceId;

export const SOURCE_NAME: Record<PostSource, string> = {
  x: "X",
  threads: "Threads",
  bluesky: "Bluesky",
  mastodon: "Mastodon",
  hacker_news: "Hacker News",
  ...(Object.fromEntries(Object.entries(PLACES).map(([id, p]) => [id, p.name])) as Record<PlaceId, string>),
};

export type Post = {
  source: PostSource;
  /** The name to greet them by, or their username when they show no name. Empty when only an id is known. */
  author: string;
  /** Tells two people on the same network apart. */
  handle: string;
  link: string;
  text: string;
  /** Null when the site does not show a date to people who are not signed in. */
  postedAt: Date | null;
  /**
   * Only on posts Claude read in a web result, whose page still has to be opened. True when the words have to be
   * found there, false when the title of the result already has them. Not set on posts a network gave itself.
   */
  unchecked?: boolean;
};

/** What to look for: phrases as people write them, and hashtags without the #. */
export type SearchWords = { phrases: string[]; tags: string[] };

export type Searcher = {
  source: PostSource;
  /** How old a post may be here, when that is not FRESH_DAYS. */
  freshDays?: number;
  search: (words: SearchWords, since: Date) => Promise<Post[]>;
  /** Fills in names that cost extra to read, for the few people who were picked. */
  names?: (posts: Post[]) => Promise<Post[]>;
};

type NetworkSearcher = Searcher & { source: NetworkId };

export type SourceReport = { source: PostSource; read: number; failed: boolean };

/** "Right now" means the last two months. */
export const FRESH_DAYS = 60;
/** Most posts Claude reads in one run, shared fairly between the networks. */
export const MAX_POSTS = 120;

const quoted = (phrase: string) => `"${phrase.replace(/"/g, " ").trim()}"`;
const seconds = (d: Date) => Math.floor(d.getTime() / 1000);

/** Runs one search per phrase and keeps what worked. Throws only when every one failed. */
async function each<T>(items: string[], run: (item: string) => Promise<T[]>): Promise<T[]> {
  if (items.length === 0) return [];
  const results = await Promise.allSettled(items.map(run));
  const worked = results.filter((r) => r.status === "fulfilled");
  if (worked.length === 0) throw (results[0] as PromiseRejectedResult).reason;
  return worked.flatMap((r) => r.value);
}

// Hacker News, through the public search by Algolia. No key.

type HnHit = {
  objectID: string;
  author?: string | null;
  title?: string | null;
  story_text?: string | null;
  comment_text?: string | null;
  created_at_i?: number;
};

export function hackerNewsSearcher(): NetworkSearcher {
  return {
    source: "hacker_news",
    search: async ({ phrases }, since) =>
      each(phrases, async (phrase) => {
        const q = new URLSearchParams({
          query: quoted(phrase),
          tags: "(story,comment)",
          numericFilters: `created_at_i>${seconds(since)}`,
          hitsPerPage: "30",
          advancedSyntax: "true",
          typoTolerance: "false",
        });
        const r = await requestJson<{ hits?: HnHit[] }>("Hacker News", `https://hn.algolia.com/api/v1/search_by_date?${q}`);
        return (r.hits ?? []).flatMap((h) => {
          const text = htmlToText([h.title, h.story_text, h.comment_text].filter(Boolean).join("\n"));
          if (!h.author || !h.created_at_i || !text) return [];
          return [{ source: "hacker_news" as const, author: h.author, handle: h.author, link: `https://news.ycombinator.com/item?id=${h.objectID}`, text, postedAt: new Date(h.created_at_i * 1000) }];
        });
      }),
  };
}

// Bluesky, with the customer's own account or the one Ignita uses for searching.

type BskyPost = {
  uri: string;
  author: { did: string; handle: string; displayName?: string; labels?: { val?: string }[] };
  record: { text?: string; createdAt?: string };
  indexedAt?: string;
};

export function blueskySearcher(open: () => Promise<BlueskySession>): NetworkSearcher {
  return {
    source: "bluesky",
    search: async ({ phrases }, since) => {
      const session = await open();
      return each(phrases, async (phrase) => {
        const q = new URLSearchParams({ q: quoted(phrase), sort: "latest", since: since.toISOString(), limit: "30" });
        const r = await requestJson<{ posts?: BskyPost[] }>("Bluesky", `https://bsky.social/xrpc/app.bsky.feed.searchPosts?${q}`, {
          headers: { authorization: `Bearer ${session.accessJwt}` },
        });
        return (r.posts ?? []).flatMap((p) => {
          const posted = new Date(p.record.createdAt ?? p.indexedAt ?? "");
          const text = p.record.text?.trim();
          // People who ask to be hidden from anyone not signed in did not post for strangers.
          const hidden = p.author.labels?.some((l) => l.val === "!no-unauthenticated");
          if (!text || hidden || p.author.did === session.did || Number.isNaN(posted.getTime())) return [];
          return [
            {
              source: "bluesky" as const,
              author: p.author.displayName?.trim() || p.author.handle,
              handle: p.author.handle,
              link: `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split("/").pop()}`,
              text,
              postedAt: posted,
            },
          ];
        });
      });
    },
  };
}

/** Bluesky allows few sign ins a day, so the one for Ignita's own account is kept for an hour. */
let ownSession: { at: number; handle: string; session: Promise<BlueskySession> } | null = null;

function ownBluesky(): (() => Promise<BlueskySession>) | null {
  const handle = blueskyHandle(process.env.BLUESKY_SEARCH_HANDLE ?? "");
  const password = process.env.BLUESKY_SEARCH_APP_PASSWORD?.trim();
  if (!handle || !password) return null;
  return () => {
    if (ownSession && ownSession.handle === handle && Date.now() - ownSession.at < 60 * 60_000) return ownSession.session;
    const session = blueskySession(handle, password);
    ownSession = { at: Date.now(), handle, session };
    session.catch((err: unknown) => {
      ownSession = null;
      console.warn("Could not sign in to Bluesky with Ignita's search account. Check BLUESKY_SEARCH_HANDLE and BLUESKY_SEARCH_APP_PASSWORD.", err instanceof ToolError ? err.status : err);
    });
    return session;
  };
}

/** The customer's own Bluesky when they connected one, and Ignita's search account when there is none or theirs does not sign in. */
export function blueskyOpener(theirs: { handle: string; appPassword: string } | undefined): (() => Promise<BlueskySession>) | null {
  const own = ownBluesky();
  if (!theirs) return own;
  return async () => {
    try {
      return await blueskySession(theirs.handle, theirs.appPassword);
    } catch (err) {
      console.warn("Could not sign in to Bluesky with the customer's own account.", err instanceof ToolError ? err.status : err);
      if (!own) throw err;
      return own();
    }
  };
}

// Mastodon: full search on the customer's server when their token allows it, and public hashtags always.

type MastodonStatus = {
  id?: string;
  url?: string | null;
  content?: string;
  created_at?: string;
  visibility?: string;
  reblog?: unknown;
  account?: { acct?: string; url?: string; display_name?: string; username?: string; bot?: boolean; noindex?: boolean; indexable?: boolean };
};

/** A link that is not a hashtag or a mention. */
const OUTSIDE_LINK = /<a\b(?![^>]*\b(?:hashtag|mention)\b)[^>]*>/i;
/** Pages of 40 read for one hashtag. Most of a busy tag is ads, so one page is not enough. */
const TAG_PAGES = 3;

function mastodonPosts(rows: MastodonStatus[]): Post[] {
  return rows.flatMap((s) => {
    const a = s.account;
    // Under a hashtag, a post with a link is almost always an ad, a video or a news story.
    if (OUTSIDE_LINK.test(s.content ?? "")) return [];
    const posted = new Date(s.created_at ?? "");
    // Hashtags and links come as #<span>tag</span>, so the tags go first to keep each word whole.
    const text = htmlToText((s.content ?? "").replace(/<\/?(a|span)\b[^>]*>/gi, ""));
    // People choose whether search may show their posts. Those who said no are left out.
    if (!a?.acct || !s.url || !text || a.bot || a.noindex || a.indexable === false || s.reblog || s.visibility !== "public" || Number.isNaN(posted.getTime())) return [];
    return [{ source: "mastodon" as const, author: a.display_name?.replace(/:\w+:/g, "").trim() || a.username || a.acct, handle: a.url ?? a.acct, link: s.url, text, postedAt: posted }];
  });
}

export function mastodonSearcher(server: string, token?: string): NetworkSearcher {
  const base = `https://${server}/api`;
  const readTag = async (tag: string, since: Date): Promise<Post[]> => {
    const out: Post[] = [];
    let before = "";
    for (let page = 0; page < TAG_PAGES; page++) {
      const rows = await requestJson<MastodonStatus[]>("Mastodon", `${base}/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40${before}`, { redirect: "error" }).catch((err: unknown) => {
        // What the first pages gave is still good.
        if (page > 0) return [] as MastodonStatus[];
        throw err;
      });
      out.push(...mastodonPosts(rows));
      const last = rows.at(-1);
      if (rows.length < 40 || !last?.id || new Date(last.created_at ?? "") < since) break;
      before = `&max_id=${encodeURIComponent(last.id)}`;
    }
    return out;
  };
  return {
    source: "mastodon",
    search: async ({ phrases, tags }, since) => {
      const [byWords, byTag] = await Promise.allSettled([
        token
          ? each(phrases, async (phrase) => {
              const q = new URLSearchParams({ q: quoted(phrase), type: "statuses", limit: "30" });
              const r = await requestJson<{ statuses?: MastodonStatus[] }>("Mastodon", `${base}/v2/search?${q}`, { headers: { authorization: `Bearer ${token}` }, redirect: "error" });
              return mastodonPosts(r.statuses ?? []);
            })
          : Promise.resolve([]),
        each(tags, (tag) => readTag(tag, since)),
      ]);
      // A token made only for posting cannot search, so hashtags alone are fine.
      if (byTag.status === "rejected" && (byWords.status === "rejected" || !token)) throw byTag.reason;
      return [byWords, byTag].flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    },
  };
}

// Threads, Meta's official search of public posts.

type ThreadsPost = { text?: string; permalink?: string; timestamp?: string; username?: string };

export function threadsSearcher(token: () => Promise<string>, ownUsername: string): NetworkSearcher {
  return {
    source: "threads",
    search: async ({ phrases }, since) => {
      const auth = { authorization: `Bearer ${await token()}` };
      return each(phrases, async (phrase) => {
        const q = new URLSearchParams({ q: phrase, search_type: "RECENT", since: String(seconds(since)), limit: "30", fields: "id,text,permalink,timestamp,username" });
        const r = await requestJson<{ data?: ThreadsPost[] }>("Threads", `https://graph.threads.net/v1.0/keyword_search?${q}`, { headers: auth });
        return (r.data ?? []).flatMap((p) => {
          const posted = new Date(p.timestamp ?? "");
          if (!p.text?.trim() || !p.permalink || !p.username || Number.isNaN(posted.getTime())) return [];
          // Until Meta approves the search permission it only returns the customer's own posts.
          if (p.username.toLowerCase() === ownUsername.toLowerCase()) return [];
          return [{ source: "threads" as const, author: p.username, handle: p.username, link: p.permalink, text: p.text.trim(), postedAt: posted }];
        });
      });
    },
  };
}

// X, paid by the post read. Off unless the server has a token for it.

const X_QUERY_MAX = 512;
/** X answers at least 10 and at most 100 posts to one search. */
const X_POSTS_MIN = 10;
const X_POSTS_MAX = 100;

/** Most posts one run may read on X. Each one costs money, so it stays small unless the owner raises it. */
export function xPostsPerRun(): number {
  const n = Number(process.env.X_SEARCH_POSTS);
  return Number.isInteger(n) && n > 0 ? Math.min(X_POSTS_MAX, Math.max(X_POSTS_MIN, n)) : 50;
}

/** One search for every phrase at once, without reposts or posts that carry a link, which are mostly ads and news. */
export function xQuery(phrases: string[]): string {
  const end = " -is:retweet -has:links";
  let any = "";
  for (const p of phrases) {
    const next = any ? `${any} OR ${quoted(p)}` : quoted(p);
    if (next.length + 2 + end.length > X_QUERY_MAX) break;
    any = next;
  }
  return any ? `(${any})${end}` : "";
}

export function xSearcher(token: string): NetworkSearcher {
  const headers = { authorization: `Bearer ${token}` };
  return {
    source: "x",
    search: async ({ phrases }) => {
      const query = xQuery(phrases);
      if (!query) return [];
      // Names are not asked for here, because X charges for every person it returns.
      const q = new URLSearchParams({ query, max_results: String(xPostsPerRun()), sort_order: "recency", "tweet.fields": "created_at,author_id" });
      const r = await requestJson<{ data?: { id: string; text: string; author_id?: string; created_at?: string }[] }>("X", `https://api.x.com/2/tweets/search/recent?${q}`, { headers });
      return (r.data ?? []).flatMap((p) => {
        const posted = new Date(p.created_at ?? "");
        if (!p.author_id || !p.text.trim() || Number.isNaN(posted.getTime())) return [];
        return [{ source: "x" as const, author: "", handle: p.author_id, link: `https://x.com/i/status/${p.id}`, text: p.text.trim(), postedAt: posted }];
      });
    },
    names: async (posts) => {
      const ids = [...new Set(posts.map((p) => p.handle))];
      if (!ids.length) return posts;
      const r = await requestJson<{ data?: { id: string; name: string; username: string }[] }>("X", `https://api.x.com/2/users?${new URLSearchParams({ ids: ids.join(",") })}`, { headers });
      const byId = new Map((r.data ?? []).map((u) => [u.id, u]));
      return posts.map((p) => {
        const u = byId.get(p.handle);
        return u ? { ...p, author: u.name || u.username, handle: u.username, link: p.link.replace("x.com/i/", `x.com/${u.username}/`) } : p;
      });
    },
  };
}

// Which ones this customer gets

/** Every network Ignita can search for this workspace right now. */
export async function searchersFor(db: Db, workspace: Workspace): Promise<NetworkSearcher[]> {
  const connections = await listConnections(db, workspace.id);
  const on = (id: IntegrationId): Connection | null => {
    const c = connections.get(id);
    return c && isConnected(c) && toolAllowed(workspace, id) ? c : null;
  };
  const out: NetworkSearcher[] = [];

  const xToken = process.env.X_BEARER_TOKEN?.trim();
  if (xToken) out.push(xSearcher(xToken));

  const threads = on("threads");
  const t = threads ? readSecrets<ThreadsSecrets>(threads) : undefined;
  if (threads && t && threadsSearchOn()) out.push(threadsSearcher(() => freshToken(db, threads, "threads", t), t.username));

  const open = blueskyOpener(readSecrets<{ handle: string; appPassword: string }>(on("bluesky") ?? undefined));
  if (open) out.push(blueskySearcher(open));

  const m = readSecrets<MastodonSecrets>(on("mastodon") ?? undefined);
  const server = m ? mastodonServer(m.server) : null;
  out.push(m && server ? mastodonSearcher(server, m.accessToken) : mastodonSearcher("mastodon.social"));

  out.push(hackerNewsSearcher());
  return out;
}

/** Networks this customer could add to the search by connecting them on the Tools page. */
export function couldAdd(searchers: Pick<Searcher, "source">[]): PostSource[] {
  const have = new Set(searchers.map((s) => s.source));
  return (["bluesky", ...(threadsSearchOn() ? (["threads"] as const) : [])] as PostSource[]).filter((s) => !have.has(s));
}

const BOT = /(^|[._-])bot([._-]|$)/i;

/** Drops what is clearly not one person talking: too short to mean anything, stuffed with links or tags, or a bot. */
export function worthReading(p: Post): boolean {
  const links = (p.text.match(/https?:\/\//g) ?? []).length;
  const tags = (p.text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
  return p.text.length >= 25 && links <= 1 && tags <= 5 && !BOT.test(p.handle);
}

/**
 * Reads every network at once. One that fails or is slow never stops the
 * others. Each person comes back once, with their newest post, and no network
 * crowds out the rest.
 */
export async function gatherPosts(
  searchers: Searcher[],
  words: SearchWords,
  opts: { now?: Date; skip?: (p: Post) => boolean } = {},
): Promise<{ posts: Post[]; reports: SourceReport[] }> {
  const now = opts.now ?? new Date();
  const sinceFor = (s: Searcher) => new Date(now.getTime() - (s.freshDays ?? FRESH_DAYS) * 86_400_000);
  const results = await Promise.allSettled(searchers.map((s) => s.search(words, sinceFor(s))));
  const reports: SourceReport[] = [];
  const lists: Post[][] = [];
  results.forEach((r, i) => {
    const source = searchers[i]!.source;
    if (r.status === "rejected") {
      console.warn(`Find people could not search ${SOURCE_NAME[source]}.`, r.reason instanceof ToolError ? r.reason.message : r.reason);
      reports.push({ source, read: 0, failed: true });
      return;
    }
    const people = new Set<string>();
    const since = sinceFor(searchers[i]!);
    const list = [...r.value]
      .sort((a, b) => (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0))
      .filter((p) => {
        if ((p.postedAt && p.postedAt < since) || !worthReading(p) || opts.skip?.(p) || people.has(p.handle.toLowerCase())) return false;
        people.add(p.handle.toLowerCase());
        return true;
      });
    reports.push({ source, read: list.length, failed: false });
    lists.push(list);
  });
  const posts: Post[] = [];
  for (let i = 0; posts.length < MAX_POSTS && lists.some((l) => i < l.length); i++) {
    for (const l of lists) if (l[i] && posts.length < MAX_POSTS) posts.push(l[i]!);
  }
  return { posts, reports };
}
