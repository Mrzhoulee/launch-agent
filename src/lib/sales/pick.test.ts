import { describe, expect, it, vi } from "vitest";
import type { askStructured } from "../agent/claude";
import { checkPage, couldBePerson, pageDate, pickPaste, pickPosts, postedDate, saysIt, shortQuote } from "./pick";
import type { Post } from "./sources";

const launch = { name: "Loud", product: "An alarm app that will not stop until you are up", audience: "Heavy sleepers", productBrief: null };
const now = new Date("2026-12-28T12:00:00Z");
const post = (n: number, text: string): Post => ({ source: "bluesky", author: `Person ${n}`, handle: `p${n}`, link: `https://bsky.app/profile/p${n}/post/1`, text, postedAt: new Date("2026-12-27T08:00:00Z") });
const says = (out: unknown) => {
  const seen: Record<string, unknown>[] = [];
  const ask = (async (o: Record<string, unknown>) => {
    seen.push(o);
    return out;
  }) as unknown as typeof askStructured;
  return { ask, seen };
};

describe("picking people from real posts", () => {
  const posts = [post(1, "I slept through my alarm again, third time this week"), post(2, "Our new alarm app is out now, try it free"), post(3, "Mornings are hard sometimes")];

  it("takes links and names from the network, and drops guesses, repeats and numbers that are not there", async () => {
    const { ask, seen } = says({
      picks: [
        { post: 1, quote: "slept through my alarm again", why: "They oversleep — often.", person: true, fit: 9 },
        { post: 1, quote: "third time this week", why: "Same person.", person: true, fit: 8 },
        { post: 3, quote: "Mornings are hard", why: "Maybe.", person: true, fit: 5 },
        { post: 99, quote: "x", why: "Not a post.", person: true, fit: 9 },
      ],
    });
    const picks = await pickPosts({ id: "ws" }, launch, posts, { seeking: "people", sign: "Oversleeps", ask });
    expect(picks.map((p) => [p.post.link, p.quote, p.why])).toEqual([["https://bsky.app/profile/p1/post/1", "slept through my alarm again", "They oversleep, often."]]);
    expect(seen[0]!.charge).toBe(false);
    expect(String(seen[0]!.system)).toMatch(/Never a business/);
  });

  it("shows what they really wrote when Claude changes the quote", async () => {
    const { ask } = says({ picks: [{ post: 1, quote: "I desperately need a louder alarm app", why: "Oversleeps.", person: true, fit: 9 }] });
    const [p] = await pickPosts({ id: "ws" }, launch, posts, { seeking: "people", sign: "", ask });
    expect(p!.quote).toBe("I slept through my alarm again, third time this week");
  });

  it("drops businesses when looking for people, and keeps them when looking for businesses", async () => {
    const out = { picks: [{ post: 2, quote: "Our new alarm app is out now", why: "A shop.", person: false, fit: 9 }] };
    expect(await pickPosts({ id: "ws" }, launch, posts, { seeking: "people", sign: "", ask: says(out).ask })).toEqual([]);
    expect(await pickPosts({ id: "ws" }, launch, posts, { seeking: "businesses", sign: "", ask: says(out).ask })).toHaveLength(1);
  });

  it("does not ask Claude when there is nothing to read", async () => {
    const { ask, seen } = says({ picks: [] });
    expect(await pickPosts({ id: "ws" }, launch, [], { seeking: "people", sign: "", ask })).toEqual([]);
    expect(seen).toHaveLength(0);
  });
});

describe("checking a page from the web", () => {
  const page = (html: string) => async () => ({ html, url: "https://f.example/t/1" }) as never;
  const filler = "<p>Other people talking about their own mornings and beds.</p>".repeat(30);

  it("says yes when their words are there, no when they are not, and unknown when it cannot tell", async () => {
    expect((await checkPage("https://f.example/t/1", "I sleep right through every single alarm", now, page(`${filler}<p>I sleep right through every single alarm!</p>`))).there).toBe("yes");
    expect((await checkPage("https://f.example/t/1", "I sleep right through every single alarm", now, page(filler))).there).toBe("no");
    expect((await checkPage("https://f.example/t/1", "I sleep right through every single alarm", now, page("<p>Log in</p>"))).there).toBe("unknown");
    expect((await checkPage("https://www.facebook.com/groups/1/posts/2", "anything", now, page(filler))).there).toBe("unknown");
    expect(
      await checkPage("https://f.example/t/1", "anything", now, async () => {
        throw new Error("The page answered with error 404.");
      }),
    ).toEqual({ there: "gone", started: null });
    expect(
      await checkPage("https://f.example/t/1", "anything", now, async () => {
        throw new Error("Timed out");
      }),
    ).toEqual({ there: "unknown", started: null });
  });

  it("calls a post gone when its link only leads to a home page, like every thread of a forum that closed", async () => {
    const words = "I sleep right through every single alarm";
    const landsOn = (url: string, html = `${filler}<p>${words}</p>`) => async () => ({ html, url }) as never;
    const check = async (asked: string, url: string, html?: string) => (await checkPage(asked, words, now, landsOn(url, html))).there;
    expect(await check("https://discussions.closed.example/thread/255205376", "https://support.closed.example/")).toBe("gone");
    expect(await check("https://f.example/t/1", "https://f.example/en-us/")).toBe("gone");
    // A new address for the same thread is fine, and a login page proves nothing.
    expect(await check("https://f.example/t/1", "https://forum.f.example/t/late-again/1")).toBe("yes");
    expect(await check("https://f.example/t/1", "https://f.example/?login=1", "<p>Log in</p>")).toBe("unknown");
  });

  it("calls a thread gone when nobody can answer there anymore, by what the page shows and not by its scripts", async () => {
    const words = "I sleep right through every single alarm";
    const check = async (extra: string) => (await checkPage("https://f.example/t/1", words, now, page(`${filler}<p>${words}</p>${extra}`))).there;
    for (const closed of ["This discussion is now closed.", "Not open for further replies.", "This topic was automatically closed 30 days after the last reply."]) expect([closed, await check(`<div>${closed}</div>`)]).toEqual([closed, "gone"]);
    expect(await check('<script>{"locked":"This thread is locked."}</script>')).toBe("yes");
    expect(await check("<p>My gym was closed too</p>")).toBe("yes");
  });

  it("reads when a thread was started from the page's own code", () => {
    const day = (html: string) => pageDate(html, now)?.toISOString().slice(0, 10) ?? null;
    expect(day('<script type="application/ld+json">{"dateModified":"2026-12-20","datePublished":"2026-11-02T08:00:00Z","comment":[{"datePublished":"2026-11-05"}]}</script>')).toBe("2026-11-02");
    expect(day('<meta property="article:published_time" content="2014-03-01T00:00:00Z">')).toBe("2014-03-01");
    expect(day('<time class="ago" datetime="2026-12-01T09:00:00Z">4 weeks ago</time>')).toBe("2026-12-01");
    expect(day("<p>Posted a while ago</p>")).toBeNull();
    expect(day('<time datetime="soon">soon</time>')).toBeNull();
  });

  it("knows a store, an encyclopedia and a home page are not one person", () => {
    for (const bad of ["https://apps.apple.com/us/app/loud/id1", "https://en.wikipedia.org/wiki/Sleep", "https://www.amazon.co.uk/dp/1", "https://loud.example.com/", "https://support.apple.com/guide/iphone/alarm/ios", "https://discussions.apple.com/thread/255205376", "https://help.example.com/articles/alarms", "nope"]) expect(couldBePerson(bad)).toBe(false);
    expect(couldBePerson("https://support.google.com/pixelphone/thread/1234/alarm")).toBe(true);
    expect(couldBePerson("https://forum.example.com/t/late-again/44")).toBe(true);
  });

  it("reads only real dates that are not in the future", () => {
    expect(postedDate("2026-12-20", now)?.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(postedDate("2027-03-01", now)).toBeNull();
    expect(postedDate("last week", now)).toBeNull();
    expect(postedDate("2026-13-40", now)).toBeNull();
  });

  it("matches quotes with small differences only", () => {
    expect(saysIt("I’ve slept through my alarm — AGAIN.", "I've slept through my alarm again")).toBe(true);
    expect(saysIt("I love mornings", "I've slept through my alarm again")).toBe(false);
    expect(saysIt("anything", "")).toBe(false);
    expect(shortQuote("word ".repeat(100)).length).toBeLessThanOrEqual(243);
  });
});

describe("picking people from pasted text", () => {
  const text = "Dana Lee (https://www.facebook.com/groups/12/posts/34) 2 h I sleep through every alarm and my boss is done with me Like Reply\nMax Buy our bed shakers today";

  it("keeps only words and links that are in the paste, and takes one action", async () => {
    const { ask, seen } = says({
      picks: [
        { name: "Dana Lee", link: "https://www.facebook.com/groups/12/posts/34/", quote: "I sleep through every alarm and my boss is done with me", why: "Oversleeps.", person: true, fit: 9 },
        { name: "Ghost", link: "", quote: "I would pay anything for a loud alarm", why: "Made up.", person: true, fit: 10 },
        { name: "Max", link: "https://evil.example/x", quote: "Buy our bed shakers today", why: "Sells.", person: false, fit: 8 },
      ],
    });
    const out = await pickPaste({ id: "ws" }, { ...launch, salesTarget: { looking: "auto", who: "", wrong: [] } }, text, ask);
    expect(out.map((p) => [p.name, p.link, p.where, p.person])).toEqual([
      ["Dana Lee", "https://www.facebook.com/groups/12/posts/34", "Facebook", true],
      ["Max", "", "the page you pasted", false],
    ]);
    expect(seen[0]!.charge).toBeUndefined();
    vi.restoreAllMocks();
  });
});
