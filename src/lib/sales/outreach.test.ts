import { describe, expect, it } from "vitest";
import { cleanOutreach, outreachPrompt, salesSystem, strengthenPrompt, writeOutreach } from "./outreach";
import { cleanSearches, searchUrl, suggestSearches } from "./finder";
import type { askStructured } from "../agent/claude";

const workspace = { name: "Ignita", voice: "Casual and direct", bannedWords: ["synergy"], senderName: "Otto" };
const launch = {
  name: "Ignita",
  product: "Claude drafts your posts, outreach and replies, and you approve them",
  audience: "B2B SaaS founders",
  voice: "",
  link: "https://www.ignita.dev",
  productBrief: null,
};
const prospect = { name: "Dana Lee", email: "dana@fylla.io", link: "https://fylla.io", channel: "email" as const, notes: "Launching on Product Hunt next Tuesday" };
const page = { url: "https://fylla.io/", title: "Fylla", description: "Forms that fill themselves", text: "Fylla turns any PDF into a smart form. Launching soon." };

describe("outreach prompt", () => {
  it("gives Claude the product, the person, their page and the founder's notes", () => {
    const p = outreachPrompt(launch, prospect, page, null);
    expect(p).toContain("Claude drafts your posts, outreach and replies");
    expect(p).toContain("B2B SaaS founders");
    expect(p).toContain("Dana Lee");
    expect(p).toContain("Launching on Product Hunt next Tuesday");
    expect(p).toContain("Fylla turns any PDF into a smart form.");
    expect(p).toContain("<page>");
  });

  it("says when their page could not be read, so Claude works from the notes", () => {
    const p = outreachPrompt(launch, prospect, null, "The site blocked the request.");
    expect(p).toContain("could not be read");
    expect(p).toContain("The site blocked the request.");
    expect(p).not.toContain("<page>");
  });

  it("sets the rules: facts only, them first, no links, no meeting ask, the channel's length", () => {
    const s = salesSystem(workspace, "x");
    expect(s).toMatch(/Never invent/);
    expect(s).toMatch(/no links/i);
    expect(s).toMatch(/never ask for a call/i);
    expect(s).toMatch(/X direct message/);
    expect(s).toContain("Casual and direct");
    expect(s).toContain("synergy");
    expect(salesSystem(workspace, "email")).toMatch(/Subject/);
  });

  it("never treats what they posted to others as written to the founder", () => {
    const s = salesSystem(workspace, "x");
    expect(s).toMatch(/not to the founder/);
    expect(s).toMatch(/answering their question/);
  });

  it("asks a rewrite to fix exactly the failing checks and keep the facts", () => {
    const p = strengthenPrompt({ channel: "email", subject: "hello", message: "I built a thing.", hook: "launching on Product Hunt" }, [
      { id: "opener", ok: false, label: "Opens with them, not with you", fix: "Start with the detail about them." },
    ]);
    expect(p).toContain("Start with the detail about them.");
    expect(p).toContain("launching on Product Hunt");
    expect(p).toContain("I built a thing.");
  });
});

describe("cleaning what Claude wrote", () => {
  const raw = {
    firstName: "Dana",
    fit: "strong" as const,
    fitReason: "They launch next week and will need posts and replies.",
    hook: "Launching on Product Hunt next Tuesday",
    whyNow: "Launch is days away",
    subject: "your launch next week.",
    message: "Hi Dana,\n\nSaw Fylla launches on Product Hunt next Tuesday — big week.\n\nWorth a look?\n\n[Your name]",
    followUp1: "One idea for launch day — reply to every comment in the first hour.",
    followUp2: "Should I close this out?",
  };

  it("removes long dashes, signs with the sender's name and keeps two follow ups", () => {
    const out = cleanOutreach(raw, { channel: "email", senderName: "Otto", source: "page and notes" });
    expect(out.message).not.toMatch(/[—–]/);
    expect(out.message).toContain("next Tuesday, big week.");
    expect(out.message.endsWith("Otto")).toBe(true);
    expect(out.followUps).toHaveLength(2);
    expect(out.followUps[0]).not.toMatch(/[—–]/);
    expect(out.subject).toBe("your launch next week");
    expect(out.research).toMatchObject({ fit: "strong", hook: "Launching on Product Hunt next Tuesday", source: "page and notes" });
  });

  it("drops the subject for direct messages and keeps the placeholder without a sender name", () => {
    const out = cleanOutreach(raw, { channel: "x", senderName: "", source: "notes" });
    expect(out.subject).toBe("");
    expect(out.message).toContain("[Your name]");
  });

  it("calls Claude once with the sales rules and returns the cleaned result", async () => {
    let calls = 0;
    const ask = (async (opts: { workspaceId: string; system: string; prompt: string }) => {
      calls++;
      expect(opts.workspaceId).toBe("ws_1");
      expect(opts.system).toMatch(/cold outreach/);
      expect(opts.prompt).toContain("Dana Lee");
      return raw;
    }) as unknown as Parameters<typeof writeOutreach>[1];
    const out = await writeOutreach({ workspaceId: "ws_1", workspace, launch, prospect, page, pageProblem: null }, ask);
    expect(calls).toBe(1);
    expect(out.firstName).toBe("Dana");
    expect(out.research.source).toBe("their page and your notes");
  });
});

describe("people finder", () => {
  it("builds a search link for each site", () => {
    expect(searchUrl("x", '"any tool for" launch')).toBe("https://x.com/search?q=%22any%20tool%20for%22%20launch&f=live");
    expect(searchUrl("linkedin", "launch help")).toContain("linkedin.com/search/results/content/?keywords=launch%20help");
    expect(searchUrl("hn", "launch")).toContain("hn.algolia.com/?");
    expect(searchUrl("hn", "launch")).toContain("query=launch");
    expect(searchUrl("bluesky", "launch")).toBe("https://bsky.app/search?q=launch");
    expect(searchUrl("reddit", "launch")).toBe("https://www.reddit.com/search/?q=launch&sort=new");
    expect(searchUrl("google", "launch")).toBe("https://www.google.com/search?q=launch");
  });

  it("keeps six searches at most, drops empty and repeated ones, and adds links", () => {
    const one = { where: "x" as const, title: "Founders asking for launch help", why: "They launch soon.", query: '"launch checklist"' };
    const out = cleanSearches([one, one, { ...one, query: "  " }, ...Array.from({ length: 8 }, (_, i) => ({ ...one, query: `q${i}` }))]);
    expect(out).toHaveLength(6);
    expect(out[0]).toMatchObject({ where: "x", query: '"launch checklist"', url: searchUrl("x", '"launch checklist"') });
    expect(new Set(out.map((s) => s.query)).size).toBe(6);
  });

  it("keeps one exact phrase per search, because two together usually find nobody", () => {
    const base = { where: "hn" as const, title: "Builders asking for a tracker", why: "They are shopping now." };
    const [two] = cleanSearches([{ ...base, query: '"best way to track" "my projects" developer' }]);
    expect(two!.query).toBe('"best way to track" my projects developer');
    expect(two!.url).toBe(searchUrl("hn", '"best way to track" my projects developer'));
  });

  it("keeps X and Bluesky searches to three words, since every word must be in a short post", () => {
    const base = { title: "Builders asking for a tracker", why: "They are shopping now." };
    const out = cleanSearches([
      { ...base, where: "x", query: '"any recommendations" dev task tracker' },
      { ...base, where: "x", query: 'juggling "side projects" focus' },
      { ...base, where: "x", query: '"best way to track" "my projects" developer' },
      { ...base, where: "x", query: '"juggling" "side projects" -hiring' },
      { ...base, where: "bluesky", query: '"indie dev" working on projects' },
      { ...base, where: "reddit", query: "too many side projects at once" },
    ]);
    expect(out.map((s) => s.query)).toEqual([
      '"any recommendations" dev',
      'juggling "side projects"',
      '"best way to track"',
      '"juggling" "side projects" -hiring',
      '"indie dev" working',
      "too many side projects at once",
    ]);
    expect(out[0]!.url).toBe(searchUrl("x", '"any recommendations" dev'));
  });

  it("tells Claude to keep searches short with one exact phrase", async () => {
    let system = "";
    const ask = (async (o: { system: string }) => {
      system = o.system;
      return { searches: [] };
    }) as unknown as typeof askStructured;
    await suggestSearches({ id: "ws_1", name: "Ignita" }, { name: "wakeup", product: "One place for your projects", audience: "Developers", productBrief: null }, ask);
    expect(system).toMatch(/at most one exact phrase/);
    expect(system).toMatch(/three words at most/);
  });

  it("searches the Thai Shopee, Lazada and TikTok sites", () => {
    expect(searchUrl("shopee", "ครีมกันแดด")).toBe(`https://shopee.co.th/search?keyword=${encodeURIComponent("ครีมกันแดด")}`);
    expect(searchUrl("lazada", "honey")).toBe("https://www.lazada.co.th/catalog/?q=honey");
    expect(searchUrl("tiktok", "honey")).toBe("https://www.tiktok.com/search?q=honey");
  });

  it("keeps marketplace searches to three plain words, since their search boxes look for products", () => {
    const [shop] = cleanSearches([{ where: "shopee", title: "Thai sunscreen sellers", why: "They could sell abroad.", query: '"ครีม กันแดด" ส่งออก ขายส่ง -ปลอม' }]);
    expect(shop?.query).toBe("ครีม กันแดด ส่งออก");
    expect(shop?.url).toBe(searchUrl("shopee", "ครีม กันแดด ส่งออก"));
  });

  it("tells Claude to use the marketplaces only for people who sell online in Thailand", async () => {
    let system = "";
    const ask = (async (o: { system: string }) => {
      system = o.system;
      return { searches: [{ where: "lazada", title: "Thai honey sellers", why: "They could ship abroad.", query: "น้ำผึ้ง" }] };
    }) as unknown as typeof askStructured;
    const out = await suggestSearches({ id: "ws_1", name: "FastShip" }, { name: "CONNEX", product: "Ship overseas orders", audience: "Thai online sellers", productBrief: null }, ask);
    expect(out).toEqual([expect.objectContaining({ where: "lazada", query: "น้ำผึ้ง", url: searchUrl("lazada", "น้ำผึ้ง") })]);
    expect(system).toMatch(/Shopee and Lazada/);
    expect(system).toMatch(/sell online in Thailand/);
    // TikTok is for everyone now, because people who use a consumer app are there too.
    expect(system).toMatch(/lead with Facebook groups, Facebook posts, X, Reddit, TikTok and Threads/);
  });
});
