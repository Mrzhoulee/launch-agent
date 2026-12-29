import { afterEach, describe, expect, it, vi } from "vitest";
import type { askStructured } from "../agent/claude";
import { addFound, channelFor, cleanName, findInPaste, findPeople, notesFor, personKey, saidIn, type FoundPerson } from "./auto-find";
import type { NewProspect } from "./index";
import type { Post, Searcher } from "./sources";

const launch = { name: "CONNEX", product: "Ship overseas orders from one place", audience: "Thai online sellers", productBrief: null };
const now = new Date("2026-12-28T12:00:00Z");
const person = (name: string, link: string, email = ""): FoundPerson => ({ name, link, where: "Web", why: `${name} sells Thai snacks online and ships to Japan.`, email });
/** What Claude answers for one web result. */
const web = (name: string, link: string, over: object = {}) => ({ ...person(name, link), person: false, quote: "", posted: "", fit: 8, ...over });
const said = (name: string, link: string, over: object = {}) => web(name, link, { person: true, quote: "I sleep right through every single alarm", posted: "2026-12-20", ...over });

type Result = { url: string; title: string; pageAge: string | null };
type Sent = { system: string; prompt: string; charge?: boolean; purpose?: string; webSearch?: { maxUses: number; domains?: string[] }; onSearch?: (r: Result) => void };
/** What one site gives: the pages its search returned and the posts Claude took from them. */
type Site = { results: Partial<Result>[]; posts: { link: string; author?: string; words: string; posted?: string }[] };
/** Answers the plan, the search on each site, the web search and the reading of posts, which are told apart by what each one asks for. */
function claude(answers: { seeking?: string; places?: string[]; sites?: Record<string, Site | Error>; people?: unknown[] | Error; returned?: string[]; picks?: unknown[] }) {
  const sent: { plan?: Sent; web?: Sent; read?: Sent; sites: Sent[] } = { sites: [] };
  const ask = (async (o: Sent) => {
    if (o.webSearch?.domains) {
      sent.sites.push(o);
      const site = answers.sites?.[o.webSearch.domains[0]!];
      if (site instanceof Error) throw site;
      for (const r of site?.results ?? []) o.onSearch?.({ url: "", title: "", pageAge: null, ...r });
      return { posts: (site?.posts ?? []).map((p) => ({ author: "", posted: "", ...p })) };
    }
    if (o.webSearch) {
      for (const url of answers.returned ?? []) o.onSearch?.({ url, title: "", pageAge: null });
      sent.web = o;
      if (answers.people instanceof Error) throw answers.people;
      return { people: answers.people ?? [] };
    }
    if (o.prompt.includes("<posts>")) {
      sent.read = o;
      return { picks: answers.picks ?? [] };
    }
    sent.plan = o;
    return { seeking: answers.seeking ?? "businesses", sign: "Late for work", phrases: ["slept through my alarm"], tags: [], topics: ["heavy sleepers"], places: answers.places ?? [] };
  }) as unknown as typeof askStructured;
  return { ask, sent };
}
const post = (n: number, over: Partial<Post> = {}): Post => ({ source: "bluesky", author: `Person ${n}`, handle: `p${n}`, link: `https://bsky.app/profile/p${n}/post/1`, text: "I slept through my alarm again this morning", postedAt: new Date("2026-12-27T08:00:00Z"), ...over });
const network = (source: Post["source"], posts: Post[], names?: Searcher["names"]): Searcher => ({ source, search: async () => posts, names });
const page = (text: string) => async () => ({ html: `<p>${text}</p>${"<p>Other people talking about beds and mornings here.</p>".repeat(30)}` }) as never;
const theirWords = page("I sleep right through every single alarm");

afterEach(() => vi.restoreAllMocks());

describe("finding businesses for a launch", () => {
  it("keeps real links once, skips people already in Sales, and stops at 10", async () => {
    const many = Array.from({ length: 12 }, (_, i) => web(`Shop ${i}`, `https://shop${i}.example.com`));
    const { ask, sent } = claude({
      people: [
        web("Known", "https://known.example.com/"),
        web("Bad", "javascript:alert(1)"),
        web("Guess", "https://guess.example.com", { fit: 4 }),
        web("Twice", "https://twice.example.com"),
        web("Twice again", "https://twice.example.com/"),
        web("Mai", "https://mai.example.com", { email: "Hello@Mai.example.com" }),
        web("Odd", "https://odd.example.com", { email: "call us" }),
        ...many,
      ],
    });

    const out = await findPeople({ id: "ws_find" }, launch, ["https://known.example.com"], { ask, now });

    expect(out.people.map((p) => p.name)).toEqual(["Twice", "Mai", "Odd", ...many.slice(0, 7).map((p) => p.name)]);
    expect(out.people.find((p) => p.name === "Mai")?.email).toBe("hello@mai.example.com");
    expect(out.people.find((p) => p.name === "Odd")?.email).toBe("");
    expect(sent.web!.webSearch).toEqual({ maxUses: 8 });
    expect(sent.web!.prompt).toContain("Thai online sellers");
    expect(sent.web!.system).toMatch(/Never invent/);
  });

  it("keeps names short and drops descriptions written in the name", async () => {
    const { ask } = claude({
      people: [
        web("Gabriele (co-founder of InTheClips)", "https://x.com/gabriele"),
        web("Author of the Indie Hackers post about 5 days of marketing and 0 signups (name not shown in result)", "https://www.indiehackers.com/post/abc"),
        web("Siam Silk Co.", "https://siamsilk.example.com"),
      ],
    });
    const out = await findPeople({ id: "ws_find" }, launch, [], { ask, now });
    expect(out.people.map((p) => p.name)).toEqual(["Gabriele", "", "Siam Silk Co."]);
    expect(cleanName("Founder Studio")).toBe("Founder Studio");
    expect(cleanName("Someone who posted on r/SaaS")).toBe("");
  });
});

describe("finding people for a consumer product", () => {
  it("never returns articles, apps, businesses, old posts or posts without a date", async () => {
    const { ask, sent } = claude({
      seeking: "people",
      people: [
        said("Real", "https://forum.example.com/t/1"),
        said("App", "https://apps.apple.com/us/app/loud/id1"),
        said("Home page", "https://loud.example.com/"),
        said("Hotel", "https://hotel.example.com/wake-up", { person: false }),
        said("Article", "https://mag.example.com/best-alarms", { quote: "" }),
        said("Old", "https://forum.example.com/t/2", { posted: "2019-04-01" }),
        said("No date", "https://forum.example.com/t/3", { posted: "" }),
      ],
    });
    const out = await findPeople({ id: "ws" }, launch, [], { ask, now, fetchHtml: theirWords });
    expect(out.people.map((p) => p.name)).toEqual(["Real"]);
    expect(out.people[0]).toMatchObject({ person: true, quote: "I sleep right through every single alarm", email: "" });
    expect(sent.web!.system).toMatch(/Never a business/);
    expect(sent.web!.prompt).toContain('"slept through my alarm"');
  });

  it("drops someone whose words are not on the page, and puts checked people before unchecked ones", async () => {
    const people = [said("Walled", "https://www.facebook.com/groups/1/posts/2"), said("Checked", "https://forum.example.com/t/1")];
    const ok = await findPeople({ id: "ws" }, launch, [], { ask: claude({ seeking: "people", people }).ask, now, fetchHtml: theirWords });
    expect(ok.people.map((p) => p.name)).toEqual(["Checked", "Walled"]);
    const gone = await findPeople({ id: "ws" }, launch, [], { ask: claude({ seeking: "people", people }).ask, now, fetchHtml: page("Something else") });
    expect(gone.people.map((p) => p.name)).toEqual(["Walled"]);
  });

  it("puts real posts and web results together, clearest need first, each person once", async () => {
    const { ask, sent } = claude({
      seeking: "people",
      people: [said("Forum", "https://forum.example.com/t/1", { fit: 8 })],
      picks: [
        { post: 1, quote: "slept through my alarm again", why: "Oversleeps.", person: true, fit: 9 },
        { post: 2, quote: "slept through my alarm again", why: "Oversleeps.", person: true, fit: 7 },
      ],
    });
    const searchers = [network("bluesky", [post(1), post(2), post(3, { link: "https://bsky.app/profile/known/post/9", handle: "known" })])];
    const out = await findPeople({ id: "ws" }, launch, ["https://bsky.app/profile/known/post/1"], { ask, now, searchers, fetchHtml: theirWords });
    expect(out.people.map((p) => [p.name, p.where])).toEqual([
      ["Person 1", "Bluesky"],
      ["Forum", "Web"],
      ["Person 2", "Bluesky"],
    ]);
    expect(out.reports[0]).toEqual({ source: "bluesky", read: 2, failed: false });
    // The plan takes the one action of a run. The rest is free.
    expect([sent.plan!.charge, sent.web!.charge, sent.read!.charge]).toEqual([undefined, false, false]);
    expect(sent.sites.every((s) => s.charge === false && s.purpose === "draft")).toBe(true);
  });

  it("looks up names only for the people it picked, and works when that fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const asked: number[] = [];
    const picks = [{ post: 2, quote: "slept through my alarm again", why: "Oversleeps.", person: true, fit: 9 }];
    const x = [post(1, { source: "x", author: "", link: "https://x.com/i/status/1" }), post(2, { source: "x", author: "", link: "https://x.com/i/status/2" })];
    const named = network("x", x, async (posts) => {
      asked.push(posts.length);
      return posts.map((p) => ({ ...p, author: "Lee", link: "https://x.com/lee/status/2" }));
    });
    const out = await findPeople({ id: "ws" }, launch, [], { ask: claude({ seeking: "people", picks }).ask, now, searchers: [named] });
    expect(asked).toEqual([1]);
    expect(out.people.map((p) => [p.name, p.link, channelFor(p)])).toEqual([["Lee", "https://x.com/lee/status/2", "x"]]);

    const broken = network("x", x, async () => {
      throw new Error("no credits");
    });
    const still = await findPeople({ id: "ws" }, launch, [], { ask: claude({ seeking: "people", picks }).ask, now, searchers: [broken] });
    expect(still.people.map((p) => p.link)).toEqual(["https://x.com/i/status/2"]);
  });

  it("still gives people from the networks when the web search fails, and fails when there is nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const picks = [{ post: 1, quote: "slept through my alarm again", why: "Oversleeps.", person: true, fit: 9 }];
    const down = new Error("The web search is down.");
    const out = await findPeople({ id: "ws" }, launch, [], { ask: claude({ seeking: "people", people: down, picks }).ask, now, searchers: [network("bluesky", [post(1)])] });
    expect(out.people).toHaveLength(1);
    expect(out.webFailed).toBe(true);
    await expect(findPeople({ id: "ws" }, launch, [], { ask: claude({ seeking: "people", people: down }).ask, now, searchers: [] })).rejects.toThrow("The web search is down.");
  });

  it("leaves out a link the web search never returned", async () => {
    const people = [said("Real", "https://forum.example.com/t/1"), said("Made up", "https://forum.example.com/t/999")];
    const { ask } = claude({ seeking: "people", people, returned: ["https://forum.example.com/t/1/"] });
    const out = await findPeople({ id: "ws" }, launch, [], { ask, now, fetchHtml: theirWords });
    expect(out.people.map((p) => p.name)).toEqual(["Real"]);
  });

  it("looks through Facebook groups and the sites Claude chose, and checks what it found there", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const group = "https://www.facebook.com/groups/12/posts/34/";
    const fresh = "https://www.mumsnet.com/talk/sleep/1-late-again";
    const old = "https://www.mumsnet.com/talk/sleep/2-late-again";
    const words = "I sleep right through every single alarm";
    const { ask, sent } = claude({
      seeking: "people",
      places: ["mumsnet", "quora"],
      sites: {
        "facebook.com/groups": { results: [{ url: group, title: "Heavy sleepers" }], posts: [{ link: group, author: "Dana", words }] },
        "mumsnet.com": { results: [{ url: fresh }, { url: old }], posts: [{ link: fresh, author: "owl1", words }, { link: old, author: "owl2", words }] },
        "quora.com": new Error("The site said no."),
      },
      picks: [1, 2, 3].map((n) => ({ post: n, quote: words, why: "Oversleeps.", person: true, fit: 9 })),
    });
    const fetchHtml = (async (link: string) => ({ url: link, html: `<time datetime="${link === fresh ? "2026-12-20" : "2015-01-01"}"></time><p>${words}</p>` })) as never;

    const out = await findPeople({ id: "ws" }, launch, [], { ask, now, fetchHtml });

    expect(sent.sites.map((s) => s.webSearch!.domains)).toEqual([["facebook.com/groups"], ["mumsnet.com"], ["quora.com"]]);
    // The old thread is gone, and the group nobody could open comes after the checked one.
    expect(out.people.map((p) => [p.name, p.where, p.postedAt?.toISOString().slice(0, 10) ?? null, p.unopened ?? false])).toEqual([
      ["owl1", "Mumsnet", "2026-12-20", false],
      ["Dana", "Facebook groups", null, true],
    ]);
    expect(notesFor(out.people[1]!)).toBe(`They posted this on Facebook groups, no date shown: "${words}" Oversleeps.`);
    expect(saidIn(notesFor(out.people[1]!))).toBe(`"${words}"`);
    expect(out.reports).toContainEqual({ source: "quora", read: 0, failed: true });
  });

  it("opens the page even when the search result shows their words, and drops a post that is gone", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const link = (n: number) => `https://www.mumsnet.com/talk/sleep/${n}-late-again`;
    const words = "I sleep right through every single alarm";
    const { ask } = claude({
      seeking: "people",
      places: ["mumsnet"],
      sites: { "mumsnet.com": { results: [1, 2, 3].map((n) => ({ url: link(n), title: words, pageAge: "December 20, 2026" })), posts: [1, 2, 3].map((n) => ({ link: link(n), author: `owl${n}`, words })) } },
      picks: [1, 2, 3].map((n) => ({ post: n, quote: words, why: "Oversleeps.", person: true, fit: 9 })),
    });
    const pages: Record<string, { url: string; html: string }> = {
      [link(1)]: { url: "https://www.mumsnet.com/", html: "<p>Welcome</p>" },
      [link(2)]: { url: link(2), html: `<p>${"Loading the thread. ".repeat(80)}</p>` },
      [link(3)]: { url: link(3), html: `<p>${words}</p><p>This thread is closed</p>` },
    };
    const out = await findPeople({ id: "ws" }, launch, [], { ask, now, fetchHtml: (async (l: string) => pages[l]) as never });
    expect(out.people.map((p) => [p.name, p.unopened ?? false])).toEqual([["owl2", false]]);
  });

  it("knows one person by two links to their posts", () => {
    expect(personKey("https://x.com/Lee/status/1")).toBe(personKey("https://twitter.com/lee/status/2?s=20"));
    expect(personKey("https://x.com/i/status/1")).toBeNull();
    expect(personKey("https://forum.example.com/t/1")).toBeNull();
  });

  it("keeps their own words for the message and the card", () => {
    const p: FoundPerson = { ...person("Sam", "https://bsky.app/profile/sam/post/1"), where: "Bluesky", why: "They oversleep.", quote: 'my boss said "again?" today', postedAt: new Date("2026-12-27T08:00:00Z"), person: true };
    const notes = notesFor(p);
    expect(notes).toBe("They posted this on Bluesky on December 27, 2026: \"my boss said 'again?' today\" They oversleep.");
    expect(saidIn(notes)).toBe("\"my boss said 'again?' today\"");
    expect(saidIn("Sells snacks. Found on Web.")).toBe("");
  });

  it("skips known people in what the founder pasted", async () => {
    const text = "Dana (https://www.reddit.com/r/sleep/comments/1) I sleep right through every single alarm. Lou (https://www.reddit.com/r/sleep/comments/2) I sleep right through every single alarm";
    const ask = (async () => ({ picks: [1, 2].map((n) => ({ name: n === 1 ? "Dana" : "Lou", link: `https://www.reddit.com/r/sleep/comments/${n}`, quote: "I sleep right through every single alarm", why: "Oversleeps.", person: true, fit: 9 })) })) as unknown as typeof askStructured;
    const out = await findInPaste({ id: "ws" }, launch, text, ["https://www.reddit.com/r/sleep/comments/1/"], ask, now);
    expect(out.map((p) => p.name)).toEqual(["Lou"]);
  });
});

describe("adding people", () => {
  it("picks how to reach each person", () => {
    expect(channelFor(person("A", "https://a.example.com", "a@a.example.com"))).toBe("email");
    expect(channelFor(person("B", "https://www.linkedin.com/in/dana"))).toBe("linkedin");
    expect(channelFor(person("C", "https://x.com/dana"))).toBe("x");
    expect(channelFor(person("D", "https://twitter.com/dana"))).toBe("x");
    expect(channelFor(person("E", "https://shopee.co.th/maishop"))).toBe("other");
  });

  it("adds each person through the add person flow and keeps going past a failure", async () => {
    const seen: NewProspect[] = [];
    const add = async (input: NewProspect) => {
      seen.push(input);
      if (input.name === "Broken") throw new Error("could not add");
    };
    const people = [person("Dana", "https://www.linkedin.com/in/dana"), person("Broken", "https://broken.example.com"), person("Mai", "https://mai.example.com", "hello@mai.example.com")];

    const res = await addFound("lch_1", people, add);

    expect(res).toEqual({ added: 2, failed: 1 });
    expect(seen[0]).toEqual({ launchId: "lch_1", name: "Dana", email: "", link: "https://www.linkedin.com/in/dana", channel: "linkedin", notes: "Dana sells Thai snacks online and ships to Japan. Found on Web." });
    expect(seen[2]!.channel).toBe("email");
  });

  it("marks a private person so nobody looks for their email", async () => {
    const seen: NewProspect[] = [];
    await addFound("lch_1", [{ ...person("Sam", "https://bsky.app/profile/sam/post/1"), person: true }], async (input) => void seen.push(input));
    expect(seen[0]!.emailSearch).toBe("skip");
  });
});
