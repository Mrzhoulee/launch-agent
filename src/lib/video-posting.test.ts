import { describe, expect, it } from "vitest";
import { checkPayload } from "./checks";
import { parseEditedPayload } from "./payload";
import type { ClipPayload } from "./types";
import { videoConsent, youtubeTitle } from "./video-posting";

/** TikTok's and YouTube's rules for apps that post for people. */

const clip = (more: Partial<ClipPayload> = {}): ClipPayload => ({ kind: "clip", hook: "Hook", caption: "Caption", shots: [], lengthSeconds: 20, videoUrl: "https://cdn.example.com/v.mp4", ...more });
const tiktok = (t?: ClipPayload["tiktok"]) => checkPayload(clip({ tiktok: t }), { tool: "tiktok" });

describe("TikTok videos", () => {
  it("wait until someone picks who can see them", () => {
    expect(tiktok()[0]).toMatch(/Choose who can see/);
    expect(tiktok({ privacy: "SELF_ONLY" })).toEqual([]);
  });

  it("do not ask for anything while there is no video", () => {
    expect(checkPayload(clip({ videoUrl: undefined }), { tool: "tiktok" })).toEqual([]);
  });

  it("follow the rules for promotions", () => {
    expect(tiktok({ privacy: "PUBLIC_TO_EVERYONE", promotes: true })).toEqual(["You need to indicate if your content promotes yourself, a third party, or both."]);
    expect(tiktok({ privacy: "SELF_ONLY", promotes: true, brandedContent: true })).toEqual(["Branded content visibility cannot be set to private."]);
    expect(tiktok({ privacy: "SELF_ONLY", promotes: true, yourBrand: true })).toEqual([]);
  });

  it("show the policy that fits next to the button", () => {
    const names = (t: ClipPayload["tiktok"]) => videoConsent("tiktok", clip({ tiktok: t }))?.links.map((l) => l.text);
    expect(names({ privacy: "PUBLIC_TO_EVERYONE" })).toEqual(["Music Usage Confirmation"]);
    expect(names({ promotes: true, brandedContent: true })).toEqual(["Branded Content Policy", "Music Usage Confirmation"]);
    expect(videoConsent("instagram", clip())).toBeNull();
  });
});

describe("YouTube videos", () => {
  it("keep the person's title as written, and say when it is too long", () => {
    expect(youtubeTitle(clip())).toBe("Hook");
    expect(youtubeTitle(clip({ youtube: { title: " My title " } }))).toBe("My title");
    expect(checkPayload(clip({ hook: "a".repeat(120) }), { tool: "youtube" })[0]).toMatch(/20 characters over/);
    expect(checkPayload(clip({ caption: "a < b" }), { tool: "youtube" })[0]).toMatch(/does not allow/);
  });
});

describe("saving the choices", () => {
  it("keeps valid ones and refuses made up ones", () => {
    const ok = parseEditedPayload(clip({ tiktok: { privacy: "SELF_ONLY", comment: true }, youtube: { privacy: "private" } }));
    expect(ok.ok && ok.payload).toMatchObject({ tiktok: { privacy: "SELF_ONLY", comment: true }, youtube: { privacy: "private" } });
    expect(parseEditedPayload({ ...clip(), tiktok: { privacy: "EVERYONE" } }).ok).toBe(false);
  });
});
