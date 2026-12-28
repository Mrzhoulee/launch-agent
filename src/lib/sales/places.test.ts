import { describe, expect, it } from "vitest";
import type { askStructured } from "../agent/claude";
import { placeSearcher } from "./place-search";
import { dateInLink, isPostOn, MAX_PLACES, pageAge, pickPlaces, PLACE_IDS, PLACES, type PlaceId } from "./places";

const now = new Date("2026-12-28T12:00:00Z");
const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe("choosing sites", () => {
  it("always looks in Facebook groups, and stays within the most sites one run may cost", () => {
    expect(pickPlaces(["pantip", "quora", "nonsense"], "people")).toEqual(["facebook_groups", "pantip", "quora"]);
    expect(pickPlaces(PLACE_IDS, "both")).toHaveLength(MAX_PLACES);
    expect(pickPlaces([], "businesses")).toContain("linkedin");
  });

  it("does not search X or Bluesky twice when Ignita reads them directly", () => {
    expect(pickPlaces(["x_web", "bluesky_web", "tumblr"], "people", ["x", "bluesky"])).toEqual(["facebook_groups", "tumblr"]);
    expect(pickPlaces(["x_web"], "people", ["mastodon"])).toEqual(["facebook_groups", "x_web"]);
  });
});

describe("telling posts from everything else", () => {
  const posts: Record<PlaceId, string> = {
    facebook_groups: "https://www.facebook.com/groups/12/posts/34/",
    x_web: "https://x.com/someone/status/2131127116179640813",
    bluesky_web: "https://bsky.app/profile/someone.bsky.social/post/3lueeunrpss26",
    linkedin: "https://je.linkedin.com/posts/someone_startups-activity-7153650472526970880-D5BH",
    tiktok: "https://www.tiktok.com/@someone/video/7377875420030438698",
    quora: "https://www.quora.com/I-kept-sleeping-through-my-alarms-What-should-I-do",
    tumblr: "https://www.tumblr.com/someone/733379683125772288/late-again",
    lemmy: "https://lemmy.world/post/9093927",
    mumsnet: "https://www.mumsnet.com/talk/sleep/4916414-how-to-not-keep-hitting-the-snooze-button",
    student_room: "https://www.thestudentroom.co.uk/showthread.php?t=6783240",
    indie_hackers: "https://www.indiehackers.com/post/launched-my-app-but-it-only-has-10-users-d01c10d311",
    product_hunt: "https://www.producthunt.com/p/general/i-have-zero-users-and-it-s-killing-my-motivation",
    shopify: "https://community.shopify.com/t/no-sales/573193",
    apple: "https://discussions.apple.com/thread/256138596?page=2",
    macrumors: "https://forums.macrumors.com/threads/iphone-alarm.336556/",
    steam: "https://steamcommunity.com/app/2142790/discussions/0/586183319262298467/",
    nairaland: "https://www.nairaland.com/5387094/cant-wake-up-earlier-than/1",
    pantip: "https://pantip.com/topic/42040187",
    gutefrage: "https://www.gutefrage.net/frage/ich-hoere-keine-wecker",
    chiebukuro: "https://detail.chiebukuro.yahoo.co.jp/qa/question_detail/q11312363951",
    forocoches: "https://forocoches.com/foro/showthread.php?t=5070149",
  };
  it("knows one post on every site", () => {
    for (const id of PLACE_IDS) expect([id, isPostOn(id, posts[id])]).toEqual([id, true]);
  });

  it("turns down profiles, shops, topic pages and other sites", () => {
    expect(isPostOn("facebook_groups", "https://www.facebook.com/groups/heavysleepers")).toBe(false);
    expect(isPostOn("facebook_groups", "https://www.facebook.com/marketplace/item/2109410415908776/")).toBe(false);
    expect(isPostOn("x_web", "https://x.com/loudalarm")).toBe(false);
    expect(isPostOn("bluesky_web", "https://bsky.app/profile/someone.bsky.social")).toBe(false);
    expect(isPostOn("tiktok", "https://www.tiktok.com/discover/best-alarms-for-heavy-sleepers")).toBe(false);
    expect(isPostOn("quora", "https://www.quora.com/profile/Someone")).toBe(false);
    expect(isPostOn("quora", "https://quora.com.evil.example/I-sleep")).toBe(false);
    expect(isPostOn("pantip", "not a link")).toBe(false);
  });
});

describe("dates", () => {
  it("reads the exact day from the number in the link", () => {
    expect(day(dateInLink("https://x.com/someone/status/1970912146235195760"))).toBe("2025-09-24");
    expect(day(dateInLink("https://www.linkedin.com/posts/someone_startups-activity-7153650472526970880-D5BH"))).toBe("2024-01-18");
    expect(day(dateInLink("https://www.tiktok.com/@someone/video/7377875420030438698"))).toBe("2024-06-07");
    expect(day(dateInLink("https://bsky.app/profile/someone.bsky.social/post/3lueeunrpss26"))).toBe("2025-07-20");
    for (const none of ["https://www.facebook.com/groups/12/posts/1108105384188646", "https://x.com/someone", "https://x.com/someone/status/12", "nope"]) expect(dateInLink(none)).toBeNull();
  });

  it("reads how old the search says a page is", () => {
    expect(day(pageAge("April 30, 2025", now))).toBe("2025-04-30");
    expect(day(pageAge("3 days ago", now))).toBe("2026-12-25");
    expect(day(pageAge("a week ago", now))).toBe("2026-12-21");
    expect(pageAge("recently", now)).toBeNull();
    expect(pageAge(null, now)).toBeNull();
  });
});

describe("searching one site", () => {
  const launch = { name: "Loud", product: "An alarm app", audience: "Heavy sleepers", productBrief: null };
  type Sent = { system: string; purpose: string; charge: boolean; webSearch: unknown; onSearch: (r: { url: string; title: string; pageAge: string | null }) => void };
  const run = async (place: PlaceId, results: { url: string; title?: string; pageAge?: string }[], posts: { link: string; author?: string; words: string; posted?: string }[]) => {
    let sent: Sent | null = null;
    const ask = (async (o: Sent) => {
      sent = o;
      for (const r of results) o.onSearch({ title: "", pageAge: null, ...r });
      return { posts: posts.map((p) => ({ author: "", posted: "", ...p })) };
    }) as unknown as typeof askStructured;
    const s = placeSearcher(place, { workspaceId: "ws", launch, plan: { seeking: "people", sign: "Late for work" }, now, ask });
    return { posts: await s.search({ phrases: ["slept through my alarm"], tags: [] }, now), sent: sent! as Sent };
  };
  const words = "I set ten alarms and somehow sleep through all of them";

  it("searches only that site with the fast model, takes no action, and asks for newer posts", async () => {
    const { sent } = await run("facebook_groups", [], []);
    expect(sent.webSearch).toEqual({ maxUses: 3, domains: ["facebook.com/groups"] });
    expect([sent.purpose, sent.charge]).toEqual(["draft", false]);
    expect(sent.system).toContain('"December 2026"');
  });

  it("keeps only posts its search returned, with the date from the link", async () => {
    const real = "https://x.com/someone/status/2131127116179640813";
    const { posts } = await run(
      "x_web",
      [{ url: real, title: `Sam on X: "${words}" / X` }, { url: "https://x.com/loudalarm", title: "Loud" }],
      [
        { link: real, author: "Sam", words, posted: "2020-01-01" },
        { link: "https://x.com/ghost/status/2131127116179640999", author: "Ghost", words },
        { link: "https://x.com/loudalarm", author: "Loud", words },
      ],
    );
    expect(posts).toHaveLength(1);
    // The words stand in the title X gives, so nobody has to open the page to check them.
    expect(posts[0]).toMatchObject({ source: "x_web", author: "Sam", link: real, text: words, unchecked: false });
    expect(day(posts[0]!.postedAt)).toBe("2026-12-10");
  });

  it("leaves out a page nobody touched for a year, and keeps one with no date to be checked later", async () => {
    const url = (n: number) => `https://www.quora.com/I-sleep-through-alarms-${n}`;
    const { posts } = await run("quora", [{ url: url(1), pageAge: "May 2, 2019" }, { url: url(2), pageAge: "December 2, 2026" }, { url: url(3) }], [1, 2, 3].map((n) => ({ link: url(n), words })));
    expect(posts.map((p) => [p.link, p.postedAt, p.unchecked])).toEqual([
      [url(2), null, true],
      [url(3), null, true],
    ]);
  });

  it("names every site once", () => {
    expect(new Set(PLACE_IDS.map((p) => PLACES[p].name)).size).toBe(PLACE_IDS.length);
  });
});
