import { describe, expect, it } from "vitest";
import type { askStructured } from "../agent/claude";
import { searchesFromPlan, searchUrl } from "./finder";
import { cleanPhrases, cleanTags, planSearch } from "./search-plan";
import { targetLines, targetOf, withWho, withWrong, wrongLinks } from "./target";

const launch = { name: "Loud", product: "An alarm app", audience: "Heavy sleepers", productBrief: null };

describe("planning a search", () => {
  it("keeps short phrases people type and drops the rest", () => {
    expect(cleanPhrases(['"slept through my alarm"', "Slept through my alarm.", "alarm", "one two three four five six seven", "late (for) work", "ตื่นสายทุกวัน"])).toEqual(["slept through my alarm", "late for work", "ตื่นสายทุกวัน"]);
    expect(cleanTags(["#HeavySleeper", "heavysleeper", "a", "not a morning person"])).toEqual(["heavysleeper", "notamorningperson"]);
  });

  it("tells Claude what the founder said, and the founder's choice wins", async () => {
    let sent: { system: string; prompt: string; charge?: boolean } | null = null;
    const ask = (async (o: { system: string; prompt: string }) => {
      sent = o;
      return { seeking: "businesses", sign: "Late again", phrases: ["late for work again"], tags: [], topics: ["heavy sleepers"], places: ["mumsnet", "quora"] };
    }) as unknown as typeof askStructured;
    const salesTarget = withWrong(withWho(null, { looking: "people", who: "Sleeps through three alarms" }), { link: "https://hotel.example", about: "A hotel chain with wake up calls", reason: "business" });
    const plan = await planSearch({ id: "ws" }, { ...launch, salesTarget }, ask);
    expect(plan).toEqual({ seeking: "people", sign: "Late again", phrases: ["late for work again"], tags: [], topics: ["heavy sleepers"], places: ["mumsnet", "quora"] });
    expect(sent!.system).toContain("pantip: Pantip, people in Thailand");
    expect(sent!.prompt).toContain("Sleeps through three alarms");
    expect(sent!.prompt).toContain("A hotel chain with wake up calls (A business, not a person)");
    // The one action a run costs is taken here, before anything is searched.
    expect(sent!.charge).toBeUndefined();
  });

  it("makes ready searches for the sites no app may search", () => {
    const made = searchesFromPlan({ seeking: "people", phrases: ["slept through my alarm", "late for work again"], topics: ["heavy sleepers"] });
    expect(made.map((s) => [s.where, s.query])).toEqual([
      ["facebook_groups", "heavy sleepers"],
      ["facebook", "late for work again"],
      ["reddit", '"slept through my alarm"'],
      ["x", '"late for work again"'],
      ["tiktok", "slept through my alarm"],
      ["threads", '"late for work again"'],
    ]);
    expect(made[0]!.url).toBe("https://www.facebook.com/search/groups?q=heavy%20sleepers");
    expect(searchesFromPlan({ seeking: "people", phrases: [], topics: [] })).toEqual([]);
    expect(searchUrl("facebook", "late again")).toBe("https://www.facebook.com/search/posts?q=late%20again");
  });
});

describe("what the founder taught Ignita", () => {
  it("starts empty and says nothing to Claude", () => {
    expect(targetOf(null)).toEqual({ looking: "auto", who: "", wrong: [] });
    expect(targetLines(targetOf(null))).toEqual([]);
  });

  it("remembers wrong people once, newest first, with their links", () => {
    let t = withWrong(null, { link: "https://a.example", about: "A", reason: "seller" });
    t = withWrong(t, { link: "https://b.example", about: "B", reason: "no_need" });
    t = withWrong(t, { link: "https://a.example", about: "A again", reason: "business" });
    expect(t.wrong.map((w) => w.about)).toEqual(["A again", "B"]);
    expect(wrongLinks(t)).toEqual(["https://a.example", "https://b.example"]);
    expect(withWho(t, { looking: "both", who: "  Late   people " })).toMatchObject({ looking: "both", who: "Late people", wrong: t.wrong });
  });
});
