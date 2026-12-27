import { describe, expect, it } from "vitest";
import type { askStructured } from "../agent/claude";
import { PageError } from "../page-reader";
import { audienceLabel, checkAudience, countIn, creatorProfile, findCreators, subscribersOn } from "./creators";

const launch = { name: "CONNEX", product: "Ship overseas orders from one place", audience: "Thai online sellers", productBrief: null };
const creator = (name: string, link: string, followers = "") => ({ name, link, followers, why: `${name} posts weekly about selling online.`, email: "" });
const channelPage = (label: string) => `<html><script>{"content":"⁨@other⁩ • ⁨172 subscribers⁩"},{"accessibilityLabel":"${label}"}</script></html>`;

describe("creator links", () => {
  it("turns any page of theirs into the profile, and refuses links that are not one creator", () => {
    expect(creatorProfile("https://www.youtube.com/@mia/shorts")).toEqual({ platform: "YouTube", url: "https://www.youtube.com/@mia" });
    expect(creatorProfile("https://m.youtube.com/channel/UCabc123/videos")).toEqual({ platform: "YouTube", url: "https://www.youtube.com/channel/UCabc123" });
    expect(creatorProfile("https://twitter.com/mia/status/123")).toEqual({ platform: "X", url: "https://x.com/mia" });
    expect(creatorProfile("https://www.instagram.com/mia.builds/?hl=en")).toEqual({ platform: "Instagram", url: "https://www.instagram.com/mia.builds" });
    expect(creatorProfile("https://www.tiktok.com/@mia/video/1")).toEqual({ platform: "TikTok", url: "https://www.tiktok.com/@mia" });
    for (const bad of ["https://www.youtube.com/watch?v=abc", "https://www.instagram.com/reel/abc", "https://x.com/search?q=a", "https://x.com/i/communities/1", "https://example.com/mia", "javascript:alert(1)"]) {
      expect(creatorProfile(bad)).toBeNull();
    }
  });
});

describe("audience size", () => {
  it("reads counts the way pages write them", () => {
    expect(countIn("12.3K")).toBe(12_300);
    expect(countIn("1.14 thousand")).toBe(1_140);
    expect(countIn("1,204 followers")).toBe(1_204);
    expect(countIn("2M")).toBe(2_000_000);
    expect(countIn("")).toBeNull();
    expect(countIn("a lot")).toBeNull();
  });

  it("takes the channel's own count from its page, not another channel's", () => {
    expect(subscribersOn(channelPage("8 subscribers, 28 videos"))).toBe(8);
    expect(subscribersOn(channelPage("14.3 thousand subscribers, 96 videos"))).toBe(14_300);
    expect(subscribersOn("<html>nothing</html>")).toBeNull();
  });

  it("says so when the size is not known", () => {
    expect(audienceLabel(14_300, "https://www.youtube.com/@mia")).toBe("14.3K subscribers");
    expect(audienceLabel(1_140, "https://x.com/mia")).toBe("1.1K followers");
    expect(audienceLabel(null, "https://x.com/mia")).toBe("Audience size not confirmed");
  });
});

describe("checking an audience", () => {
  it("asks YouTube for its desktop page, because servers are sent to a mobile page that hides the count", async () => {
    const asked: string[] = [];
    const fetchHtml = async (link: string) => {
      asked.push(link);
      return { html: link.endsWith("?app=desktop") ? channelPage("14.3 thousand subscribers, 96 videos") : "<title>YouTube</title>" };
    };
    expect(await checkAudience("https://m.youtube.com/@maker/videos", "", fetchHtml)).toEqual({ followers: 14_300, gone: false });
    expect(asked).toEqual(["https://www.youtube.com/@maker?app=desktop"]);
  });
});

describe("finding creators for a launch", () => {
  const pages: Record<string, string> = {
    "https://www.youtube.com/@tiny": channelPage("5 subscribers, 10 videos"),
    "https://www.youtube.com/@right": channelPage("14.3 thousand subscribers, 96 videos"),
    "https://www.youtube.com/@huge": channelPage("1.2 million subscribers, 900 videos"),
  };
  const fetchHtml = async (asked: string) => {
    const link = asked.replace("?app=desktop", "");
    if (link.endsWith("@gone")) throw new PageError("The page answered with error 404. Check that it is public.");
    if (link.endsWith("@slow")) throw new PageError("The page did not load in time. Check that it is live.");
    return { url: link, html: pages[link]! };
  };

  it("checks each channel, drops tiny, huge, gone and known ones, and puts confirmed sizes first", async () => {
    let sent: { feature: string; system: string; prompt: string; webSearch?: { maxUses: number } } | null = null;
    const ask = (async (o: NonNullable<typeof sent>) => {
      sent = o;
      return {
        creators: [
          creator("Nadia", "https://x.com/nadia"),
          creator("Tiny", "https://www.youtube.com/@tiny", "50K"),
          creator("Right", "https://www.youtube.com/@right/shorts"),
          creator("Right again", "https://www.youtube.com/@Right"),
          creator("Huge", "https://www.youtube.com/@huge"),
          creator("Gone", "https://www.youtube.com/@gone"),
          creator("Slow", "https://www.youtube.com/@slow"),
          creator("Small on X", "https://x.com/small", "120"),
          creator("Insta", "https://www.instagram.com/insta", "8,200 followers"),
          creator("Known", "https://x.com/Known/status/1"),
          creator("Not a creator page", "https://example.com/a"),
        ],
      };
    }) as unknown as typeof askStructured;

    const out = await findCreators({ id: "ws_c" }, launch, ["https://x.com/known"], { ask, fetchHtml });

    expect(out.creators.map((c) => [c.name, c.followers])).toEqual([
      ["Right", 14_300],
      ["Insta", 8_200],
      ["Nadia", null],
      ["Slow", null],
    ]);
    expect(out.creators[0]!.link).toBe("https://www.youtube.com/@right");
    expect(out.creators[0]!.where).toBe("YouTube");
    expect(out.skipped).toBe(4);
    expect(sent!.feature).toBe("find_creators");
    expect(sent!.webSearch).toEqual({ maxUses: 10 });
    expect(sent!.prompt).toContain("Thai online sellers");
    expect(sent!.system).toMatch(/Never invent/);
  });

  it("stops at 10", async () => {
    const ask = (async () => ({ creators: Array.from({ length: 14 }, (_, i) => creator(`C${i}`, `https://x.com/c${i}`, "5K")) })) as unknown as typeof askStructured;
    expect((await findCreators({ id: "ws_c" }, launch, [], { ask, fetchHtml })).creators).toHaveLength(10);
  });
});
