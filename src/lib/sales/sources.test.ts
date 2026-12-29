import { afterEach, describe, expect, it, vi } from "vitest";
import { blueskyOpener, blueskySearcher, couldAdd, FRESH_DAYS, gatherPosts, hackerNewsSearcher, mastodonSearcher, MAX_POSTS, threadsSearcher, worthReading, xPostsPerRun, xQuery, xSearcher, type Post, type Searcher } from "./sources";

const now = new Date("2026-12-28T12:00:00Z");
const since = new Date(now.getTime() - FRESH_DAYS * 86_400_000);
const words = { phrases: ["slept through my alarm", "late for work again"], tags: ["heavysleeper"] };

const calls: { url: string; auth: string | null }[] = [];
function answer(byUrl: (url: string) => unknown) {
  calls.length = 0;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, auth: new Headers(init?.headers).get("authorization") });
    const body = byUrl(url);
    return new Response(JSON.stringify(body ?? { error: "no" }), { status: body === undefined ? 500 : 200, headers: { "content-type": "application/json" } });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const post = (over: Partial<Post> = {}): Post => ({ source: "bluesky", author: "Sam", handle: "sam", link: "https://bsky.app/profile/sam/post/1", text: "I slept through my alarm again and missed the bus", postedAt: new Date("2026-12-27T08:00:00Z"), ...over });
const searcher = (source: Post["source"], posts: Post[] | Error): Searcher => ({
  source,
  search: async () => {
    if (posts instanceof Error) throw posts;
    return posts;
  },
});

describe("reading each network", () => {
  it("reads Hacker News without a key, newest first, with a real link for each comment", async () => {
    answer(() => ({ hits: [{ objectID: "77", author: "owl", comment_text: "<p>I slept through my alarm &amp; three backups", created_at_i: 1798300000 }, { objectID: "78", author: null, comment_text: "gone", created_at_i: 1798300000 }] }));
    const posts = await hackerNewsSearcher().search({ phrases: ["slept through my alarm"], tags: [] }, since);
    expect(posts).toEqual([{ source: "hacker_news", author: "owl", handle: "owl", link: "https://news.ycombinator.com/item?id=77", text: "I slept through my alarm & three backups", postedAt: new Date(1798300000_000) }]);
    const url = new URL(calls[0]!.url);
    expect(url.searchParams.get("query")).toBe('"slept through my alarm"');
    expect(url.searchParams.get("numericFilters")).toBe(`created_at_i>${since.getTime() / 1000}`);
  });

  it("reads Bluesky as the signed in account and leaves out itself and people who hide from strangers", async () => {
    const p = (did: string, handle: string, labels: { val: string }[] = []) => ({ uri: `at://${did}/app.bsky.feed.post/abc`, author: { did, handle, displayName: "Sam R", labels }, record: { text: "slept through my alarm, late again", createdAt: "2026-12-27T08:00:00Z" } });
    answer(() => ({ posts: [p("did:1", "sam.bsky.social"), p("did:me", "me.bsky.social"), p("did:2", "shy.bsky.social", [{ val: "!no-unauthenticated" }])] }));
    const posts = await blueskySearcher(async () => ({ did: "did:me", accessJwt: "jwt" }) as never).search({ phrases: ["slept through my alarm"], tags: [] }, since);
    expect(posts.map((x) => [x.author, x.link])).toEqual([["Sam R", "https://bsky.app/profile/sam.bsky.social/post/abc"]]);
    expect(calls[0]!.auth).toBe("Bearer jwt");
  });

  it("signs in to Bluesky with Ignita's account when the customer's own is refused, and cleans a pasted handle", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("BLUESKY_SEARCH_HANDLE", "\u202A@ignita.bsky.social\u202C");
    vi.stubEnv("BLUESKY_SEARCH_APP_PASSWORD", "good");
    const tried: string[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const { identifier, password } = JSON.parse(String(init.body));
      tried.push(identifier);
      return password === "good" ? Response.json({ did: "did:ignita", accessJwt: "jwt", handle: identifier }) : Response.json({ message: "Invalid identifier or password" }, { status: 401 });
    });
    const session = await blueskyOpener({ handle: "sam.bsky.social", appPassword: "old" })!();
    expect(session.did).toBe("did:ignita");
    expect(tried).toEqual(["sam.bsky.social", "ignita.bsky.social"]);
    expect(vi.mocked(console.warn).mock.calls.map((c) => [c[0], c[1]])).toEqual([["Could not sign in to Bluesky with the customer's own account.", 401]]);
  });

  it("says when Ignita's own Bluesky account is refused, and tries it again on the next run", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("BLUESKY_SEARCH_HANDLE", "other");
    vi.stubEnv("BLUESKY_SEARCH_APP_PASSWORD", "bad");
    const tried: string[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      tried.push(JSON.parse(String(init.body)).identifier);
      return Response.json({ message: "Invalid identifier or password" }, { status: 401 });
    });
    const open = blueskyOpener(undefined)!;
    await expect(open()).rejects.toThrow();
    await expect(open()).rejects.toThrow();
    expect(tried).toEqual(["other.bsky.social", "other.bsky.social"]);
    expect(warn.mock.calls[0]).toEqual(["Could not sign in to Bluesky with Ignita's search account. Check BLUESKY_SEARCH_HANDLE and BLUESKY_SEARCH_APP_PASSWORD.", 401]);
  });

  it("does not offer Bluesky when nobody connected it and Ignita has no account for it", () => {
    vi.stubEnv("BLUESKY_SEARCH_HANDLE", "");
    expect(blueskyOpener(undefined)).toBeNull();
  });

  it("reads public Mastodon hashtags without a token, and leaves out bots and people who said no to search", async () => {
    const s = (acct: string, account: object = {}, over: object = {}) => ({ url: `https://m.social/@${acct}/1`, content: '<p>Slept through my alarm <a href="https://m.social/tags/heavysleeper" class="mention hashtag" rel="tag">#<span>heavysleeper</span></a></p>', created_at: "2026-12-27T08:00:00Z", visibility: "public", account: { acct, url: `https://m.social/@${acct}`, display_name: "", username: acct, ...account }, ...over });
    answer(() => [s("ana"), s("robo", { bot: true }), s("quiet", { noindex: true }), s("hidden", { indexable: false }), s("boost", {}, { reblog: {} }), s("ad", {}, { content: '<p>Sleep better <a href="https://shop.example" rel="nofollow">shop.example</a></p>' })]);
    const posts = await mastodonSearcher("mastodon.social").search(words, since);
    expect(posts.map((p) => p.author)).toEqual(["ana"]);
    expect(posts[0]!.text).toBe("Slept through my alarm #heavysleeper");
    expect(calls.map((c) => c.url)).toEqual(["https://mastodon.social/api/v1/timelines/tag/heavysleeper?limit=40"]);
  });

  it("reads up to three pages of a busy hashtag, and keeps what it has when a later page fails", async () => {
    const full = Array.from({ length: 40 }, (_, i) => ({ id: String(1000 - i), url: `https://m.social/@u${i}/1`, content: "<p>Slept through my alarm again today</p>", created_at: "2026-12-27T08:00:00Z", visibility: "public", account: { acct: `u${i}`, url: `https://m.social/@u${i}`, username: `u${i}` } }));
    answer(() => full);
    await mastodonSearcher("mastodon.social").search({ phrases: [], tags: ["sleep"] }, since);
    expect(calls.map((c) => new URL(c.url).searchParams.get("max_id"))).toEqual([null, "961", "961"]);
    answer((url) => (url.includes("max_id") ? undefined : full));
    expect(await mastodonSearcher("mastodon.social").search({ phrases: [], tags: ["sleep"] }, since)).toHaveLength(40);
  });

  it("reads Threads through the official search and drops the customer's own posts", async () => {
    answer(() => ({ data: [{ text: "late for work again", permalink: "https://www.threads.com/@jo/post/1", timestamp: "2026-12-27T08:00:00+0000", username: "jo" }, { text: "my app", permalink: "https://www.threads.com/@me/post/2", timestamp: "2026-12-27T08:00:00+0000", username: "Me" }] }));
    const posts = await threadsSearcher(async () => "tok", "me").search({ phrases: ["late for work again"], tags: [] }, since);
    expect(posts.map((p) => p.author)).toEqual(["jo"]);
    expect(calls[0]!.url).toContain("/v1.0/keyword_search?");
    expect(calls[0]!.url).not.toContain("tok");
  });

  it("pays X for one search and looks up names only for the people who were picked", async () => {
    answer((url) => (url.includes("/2/users") ? { data: [{ id: "9", name: "Lee", username: "leewakes" }] } : { data: [{ id: "100", text: "slept through my alarm", author_id: "9", created_at: "2026-12-27T08:00:00Z" }] }));
    const x = xSearcher("bearer");
    const posts = await x.search(words, since);
    expect(calls).toHaveLength(1);
    const q = new URL(calls[0]!.url).searchParams;
    expect(q.get("query")).toBe('("slept through my alarm" OR "late for work again") -is:retweet -has:links');
    expect(q.get("max_results")).toBe("50");
    expect(q.get("expansions")).toBeNull();
    expect(posts[0]!.link).toBe("https://x.com/i/status/100");
    const named = await x.names!(posts);
    expect(named[0]).toMatchObject({ author: "Lee", handle: "leewakes", link: "https://x.com/leewakes/status/100" });
  });

  it("keeps the X search inside its length and its cost inside the limit", () => {
    expect(xQuery(Array.from({ length: 30 }, (_, i) => `a fairly long phrase number ${i}`)).length).toBeLessThanOrEqual(512);
    expect(xQuery([])).toBe("");
    vi.stubEnv("X_SEARCH_POSTS", "5000");
    expect(xPostsPerRun()).toBe(100);
    vi.stubEnv("X_SEARCH_POSTS", "3");
    expect(xPostsPerRun()).toBe(10);
    vi.stubEnv("X_SEARCH_POSTS", "lots");
    expect(xPostsPerRun()).toBe(50);
  });
});

describe("gathering posts", () => {
  it("keeps going when one network fails, and says which one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { posts, reports } = await gatherPosts([searcher("bluesky", [post()]), searcher("x", new Error("no credits"))], words, { now });
    expect(posts).toHaveLength(1);
    expect(reports).toEqual([
      { source: "bluesky", read: 1, failed: false },
      { source: "x", read: 0, failed: true },
    ]);
  });

  it("takes each person once with their newest post, and leaves out old posts and known people", async () => {
    const { posts } = await gatherPosts(
      [
        searcher("bluesky", [
          post({ link: "https://bsky.app/profile/sam/post/old", postedAt: new Date("2026-12-20T08:00:00Z") }),
          post({ link: "https://bsky.app/profile/sam/post/new" }),
          post({ handle: "ancient", postedAt: new Date("2024-01-01T00:00:00Z") }),
          post({ handle: "known", link: "https://bsky.app/profile/known/post/1" }),
        ]),
      ],
      words,
      { now, skip: (p) => p.handle === "known" },
    );
    expect(posts.map((p) => p.link)).toEqual(["https://bsky.app/profile/sam/post/new"]);
  });

  it("shares the space fairly, so a loud network does not crowd out a quiet one", async () => {
    const loud = Array.from({ length: 300 }, (_, i) => post({ handle: `b${i}` }));
    const { posts } = await gatherPosts([searcher("bluesky", loud), searcher("hacker_news", [post({ source: "hacker_news", handle: "owl" })])], words, { now });
    expect(posts).toHaveLength(MAX_POSTS);
    expect(posts.some((p) => p.source === "hacker_news")).toBe(true);
  });

  it("lets a site keep older posts than a network, and posts with no date", async () => {
    const months = post({ source: "quora", handle: "a", postedAt: new Date("2026-06-01T00:00:00Z") });
    const { posts } = await gatherPosts([{ ...searcher("quora", [months, post({ source: "quora", handle: "b", postedAt: null })]), freshDays: 365 }, searcher("bluesky", [{ ...months, source: "bluesky" }])], words, { now });
    expect(posts.map((p) => [p.source, p.handle])).toEqual([
      ["quora", "a"],
      ["quora", "b"],
    ]);
  });

  it("drops bots, link lists and tag walls", () => {
    expect(worthReading(post())).toBe(true);
    expect(worthReading(post({ text: "late" }))).toBe(false);
    expect(worthReading(post({ handle: "alarm-bot" }))).toBe(false);
    expect(worthReading(post({ handle: "abbott" }))).toBe(true);
    expect(worthReading(post({ text: "Best alarms https://a.example https://b.example today" }))).toBe(false);
    expect(worthReading(post({ text: "Sleep better #a1 #b1 #c1 #d1 #e1 #f1 with this" }))).toBe(false);
  });

  it("offers only networks the customer can really add", () => {
    expect(couldAdd([{ source: "hacker_news" }])).toEqual(["bluesky"]);
    vi.stubEnv("THREADS_SEARCH", "true");
    expect(couldAdd([{ source: "bluesky" }])).toEqual(["threads"]);
  });
});
