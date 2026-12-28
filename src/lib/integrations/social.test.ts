import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mediaLinkValid, publicMediaUrl } from "../media-link";
import { parseEditedPayload } from "../payload";
import { signInReady, signInStart } from "./oauth";
import {
  downloadVideo,
  facebookPost,
  instagramPublish,
  threadsPost,
  tiktokChunks,
  tiktokPublish,
  videoSeconds,
  videoUrlAllowed,
  youtubeUpload,
} from "./social";

/** Facebook, Instagram, Threads, TikTok and YouTube posting, checked against each official API with the network mocked out. */

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];
let replies: Array<() => Response> = [];
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  replies.push(() => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers }));

beforeAll(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      let body: unknown = init.body;
      const raw = init.body;
      if (typeof raw === "string") {
        try {
          body = JSON.parse(raw);
        } catch {
          body = Object.fromEntries(new URLSearchParams(raw));
        }
      }
      calls.push({ url: String(url), method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string>, body });
      const next = replies.shift();
      return next ? next() : new Response("{}");
    }),
  );
});

afterEach(() => {
  calls = [];
  replies = [];
  for (const k of ["TIKTOK_AUDITED", "TIKTOK_CLIENT_ID", "TIKTOK_CLIENT_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "FACEBOOK_CLIENT_ID", "FACEBOOK_CLIENT_SECRET", "INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"]) {
    delete process.env[k];
  }
});

/** The smallest file with a movie header that says how long it is. */
function mp4(seconds: number, version = 0): Buffer {
  const head = Buffer.alloc(version ? 36 : 24);
  head.write("mvhd", 0, "latin1");
  head[4] = version;
  head.writeUInt32BE(1000, version ? 24 : 16);
  if (version) head.writeBigUInt64BE(BigInt(seconds * 1000), 28);
  else head.writeUInt32BE(seconds * 1000, 20);
  return Buffer.concat([Buffer.alloc(2048), Buffer.from("....moov....", "latin1"), head]);
}

describe("video length", () => {
  it("reads it from both kinds of movie header, and gives up quietly on anything else", () => {
    expect(videoSeconds(mp4(42))).toBe(42);
    expect(videoSeconds(mp4(600, 1))).toBe(600);
    expect(videoSeconds(Buffer.alloc(5000, 7))).toBeNull();
    expect(videoSeconds(Buffer.from("moov....mvhd", "latin1"))).toBeNull();
  });
});

describe("Facebook Pages", () => {
  it("posts text to the Page feed with the Page token", async () => {
    reply({ id: "111_222" });
    const r = await facebookPost({ pageId: "111", pageToken: "pt", pageName: "Ignita" }, "We launch today");
    expect(calls[0]!.url).toBe("https://graph.facebook.com/v25.0/111/feed");
    expect(calls[0]!.body).toEqual({ message: "We launch today", access_token: "pt" });
    expect(r.url).toBe("https://www.facebook.com/111_222");
  });

  it("posts a photo with a caption when there is an image", async () => {
    reply({ id: "333", post_id: "111_444" });
    const r = await facebookPost({ pageId: "111", pageToken: "pt", pageName: "Ignita" }, "Look", "https://ignita.dev/img.jpg");
    expect(calls[0]!.url).toBe("https://graph.facebook.com/v25.0/111/photos");
    expect(calls[0]!.body).toMatchObject({ url: "https://ignita.dev/img.jpg", caption: "Look" });
    expect(r.id).toBe("111_444");
  });
});

describe("Instagram", () => {
  const s = { accessToken: "t", userId: "17841", username: "ignita" };

  it("creates a container, waits until it is ready and publishes it", async () => {
    reply({ id: "c1" });
    reply({ status_code: "IN_PROGRESS" });
    reply({ status_code: "FINISHED" });
    reply({ id: "m1" });
    reply({ permalink: "https://www.instagram.com/p/abc/" });
    const r = await instagramPublish(s, "t", "Caption", { imageUrl: "https://ignita.dev/i.jpg" }, { pollMs: 1 });
    expect(calls[0]!.url).toBe("https://graph.instagram.com/v25.0/17841/media");
    expect(calls[0]!.headers.authorization).toBe("Bearer t");
    expect(calls[0]!.body).toEqual({ image_url: "https://ignita.dev/i.jpg", caption: "Caption" });
    expect(calls[3]!.url).toBe("https://graph.instagram.com/v25.0/17841/media_publish");
    expect(calls[3]!.body).toEqual({ creation_id: "c1" });
    expect(r).toEqual({ id: "m1", url: "https://www.instagram.com/p/abc/" });
  });

  it("posts a reel from a video link", async () => {
    reply({ id: "c2" });
    reply({ status_code: "FINISHED" });
    reply({ id: "m2" });
    await instagramPublish(s, "t", "Reel", { videoUrl: "https://cdn.example.com/v.mp4" }, { pollMs: 1 });
    expect(calls[0]!.body).toMatchObject({ media_type: "REELS", video_url: "https://cdn.example.com/v.mp4", caption: "Reel" });
  });

  it("stops when Instagram cannot process the media", async () => {
    reply({ id: "c3" });
    reply({ status_code: "ERROR" });
    await expect(instagramPublish(s, "t", "x", { imageUrl: "https://ignita.dev/i.jpg" }, { pollMs: 1 })).rejects.toThrow(/could not process/);
    expect(calls.some((c) => c.url.endsWith("/media_publish"))).toBe(false);
  });

  it("needs an image or a video", async () => {
    await expect(instagramPublish(s, "t", "x", {})).rejects.toThrow(/image or a video/);
  });
});

describe("Threads", () => {
  it("posts text in two steps", async () => {
    reply({ id: "c1" });
    reply({ id: "t1" });
    reply({ permalink: "https://www.threads.net/@ignita/post/abc" });
    const r = await threadsPost({ accessToken: "t", userId: "9", username: "ignita" }, "t", "Hello");
    expect(calls[0]!.url).toBe("https://graph.threads.net/v1.0/9/threads");
    expect(calls[0]!.body).toEqual({ media_type: "TEXT", text: "Hello" });
    expect(calls[1]!.url).toBe("https://graph.threads.net/v1.0/9/threads_publish");
    expect(r.url).toBe("https://www.threads.net/@ignita/post/abc");
  });
});

describe("TikTok", () => {
  it("cuts files the way TikTok asks", () => {
    expect(tiktokChunks(3_000_000)).toEqual({ chunkSize: 3_000_000, count: 1 });
    expect(tiktokChunks(64 * 1024 * 1024)).toEqual({ chunkSize: 64 * 1024 * 1024, count: 1 });
    expect(tiktokChunks(105 * 1024 * 1024)).toEqual({ chunkSize: 10 * 1024 * 1024, count: 10 });
  });

  const creator = { creator_nickname: "Ignita", creator_username: "ignita", privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], max_video_post_duration_sec: 60 };
  const video = { bytes: Buffer.alloc(4096, 1), mime: "video/mp4" };
  const started = () => {
    reply({ data: { publish_id: "p1", upload_url: "https://open-upload.tiktokapis.com/u/1" }, error: { code: "ok" } });
    replies.push(() => new Response(null, { status: 201 }));
  };
  const fast = { pollMs: 1, polls: 2 };

  it("never picks the audience for the person", async () => {
    await expect(tiktokPublish("tok", "c", undefined, video, fast)).rejects.toThrow(/Choose who can see/);
    expect(calls).toEqual([]);
  });

  it("stops when the account no longer offers the audience that was picked", async () => {
    reply({ data: creator, error: { code: "ok" } });
    await expect(tiktokPublish("tok", "c", { privacy: "MUTUAL_FOLLOW_FRIENDS" }, video, fast)).rejects.toThrow(/no longer offers/);
    expect(calls).toHaveLength(1);
  });

  it("stops a video longer than the account can post", async () => {
    reply({ data: creator, error: { code: "ok" } });
    await expect(tiktokPublish("tok", "c", { privacy: "SELF_ONLY" }, { bytes: mp4(90), mime: "video/mp4" }, fast)).rejects.toThrow(/90 seconds long.*up to 60/);
    expect(calls).toHaveLength(1);
  });

  it("sends the person's choices, waits for TikTok and links to the video", async () => {
    reply({ data: { ...creator, duet_disabled: true }, error: { code: "ok" } });
    started();
    reply({ data: { status: "PROCESSING_UPLOAD" }, error: { code: "ok" } });
    reply('{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7450000000000000123]},"error":{"code":"ok"}}');
    const r = await tiktokPublish("tok", "c", { privacy: "PUBLIC_TO_EVERYONE", comment: true, duet: true, promotes: true, yourBrand: true }, video, fast);
    expect(calls[1]!.body).toMatchObject({
      post_info: {
        privacy_level: "PUBLIC_TO_EVERYONE",
        disable_comment: false,
        disable_duet: true,
        disable_stitch: true,
        brand_organic_toggle: true,
        brand_content_toggle: false,
      },
    });
    expect(calls[3]).toMatchObject({ url: "https://open.tiktokapis.com/v2/post/publish/status/fetch/", body: { publish_id: "p1" } });
    expect(r).toMatchObject({ live: true, url: "https://www.tiktok.com/@ignita/video/7450000000000000123" });
  });

  it("says why TikTok refused a video", async () => {
    reply({ data: creator, error: { code: "ok" } });
    started();
    reply({ data: { status: "FAILED", fail_reason: "frame_rate_check_failed" }, error: { code: "ok" } });
    await expect(tiktokPublish("tok", "c", { privacy: "SELF_ONLY" }, video, fast)).rejects.toThrow(/frame rate/);
  });

  it("starts with everything off, uploads the file and leaves a slow video to finish", async () => {
    reply({ data: creator, error: { code: "ok" } });
    started();
    const r = await tiktokPublish("tok", "Caption #launch", { privacy: "SELF_ONLY" }, video, fast);
    expect(calls[0]!.url).toBe("https://open.tiktokapis.com/v2/post/publish/creator_info/query/");
    expect(calls[1]!.body).toMatchObject({
      post_info: {
        title: "Caption #launch",
        privacy_level: "SELF_ONLY",
        disable_comment: true,
        disable_duet: true,
        disable_stitch: true,
        brand_organic_toggle: false,
        brand_content_toggle: false,
      },
      source_info: { source: "FILE_UPLOAD", video_size: 4096, chunk_size: 4096, total_chunk_count: 1 },
    });
    expect(calls[2]!.method).toBe("PUT");
    expect(calls[2]!.headers["content-range"]).toBe("bytes 0-4095/4096");
    expect(r).toEqual({ publishId: "p1", privacy: "SELF_ONLY", live: false, url: "https://www.tiktok.com/@ignita" });
  });

  it("explains the private only rule in plain words", async () => {
    reply({ data: { privacy_level_options: ["SELF_ONLY"] }, error: { code: "ok" } });
    reply({ error: { code: "unaudited_client_can_only_post_to_private_accounts", message: "x" } });
    await expect(tiktokPublish("tok", "c", { privacy: "SELF_ONLY" }, video, fast)).rejects.toThrow(/passes review/);
  });
});

describe("YouTube", () => {
  it("starts a resumable upload, then sends the video", async () => {
    replies.push(() => new Response(null, { status: 200, headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc" } }));
    reply({ id: "vid1" });
    const r = await youtubeUpload("tok", { title: "Launch", description: "Out now", privacy: "unlisted", madeForKids: true }, { bytes: Buffer.alloc(2048), mime: "video/mp4" });
    expect(calls[0]!.url).toContain("uploadType=resumable");
    expect(calls[0]!.headers["x-upload-content-length"]).toBe("2048");
    expect(calls[0]!.body).toMatchObject({ snippet: { title: "Launch", description: "Out now" }, status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: true } });
    expect(calls[1]!.url).toBe("https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc");
    expect(calls[1]!.method).toBe("PUT");
    expect(r.url).toBe("https://www.youtube.com/shorts/vid1");
  });

  it("does not ask for Gmail or Calendar access along with YouTube", () => {
    process.env.GOOGLE_CLIENT_ID = "g";
    process.env.GOOGLE_CLIENT_SECRET = "s";
    expect(new URL(signInStart("youtube").url).searchParams.has("include_granted_scopes")).toBe(false);
  });
});

describe("video links", () => {
  it("allows public https links only", () => {
    expect(videoUrlAllowed("https://cdn.example.com/clip.mp4")).toBe(true);
    expect(videoUrlAllowed("http://cdn.example.com/clip.mp4")).toBe(false);
    expect(videoUrlAllowed("https://127.0.0.1/clip.mp4")).toBe(false);
    expect(videoUrlAllowed("https://localhost/clip.mp4")).toBe(false);
    expect(videoUrlAllowed("https://[::1]/clip.mp4")).toBe(false);
    expect(videoUrlAllowed("https://metadata.internal/x")).toBe(false);
    expect(videoUrlAllowed("https://user:pw@example.com/x.mp4")).toBe(false);
  });

  it("refuses a page instead of a video file", async () => {
    reply("<html></html>", 200, { "content-type": "text/html" });
    await expect(downloadVideo("https://drive.example.com/view")).rejects.toThrow(/not a video file/);
  });

  it("saves a clip's video link when the draft is edited, and drops an empty one", () => {
    const base = { kind: "clip", hook: "Hook", caption: "Cap", shots: ["a"], lengthSeconds: 20 };
    const withLink = parseEditedPayload({ ...base, videoUrl: "https://cdn.example.com/v.mp4" });
    expect(withLink.ok && withLink.payload.kind === "clip" && withLink.payload.videoUrl).toBe("https://cdn.example.com/v.mp4");
    const empty = parseEditedPayload({ ...base, videoUrl: "" });
    expect(empty.ok && empty.payload.kind === "clip" && empty.payload.videoUrl).toBeUndefined();
    expect(parseEditedPayload({ ...base, videoUrl: "http://x.com/v.mp4" }).ok).toBe(false);
  });
});

describe("public image links", () => {
  it("work until they expire and cannot be forged", () => {
    const now = Date.now();
    const u = new URL(publicMediaUrl("med_1", now));
    const exp = u.searchParams.get("exp");
    const sig = u.searchParams.get("sig");
    expect(mediaLinkValid("med_1", exp, sig, now)).toBe(true);
    expect(mediaLinkValid("med_2", exp, sig, now)).toBe(false);
    expect(mediaLinkValid("med_1", exp, "x" + sig, now)).toBe(false);
    expect(mediaLinkValid("med_1", exp, sig, now + 2 * 3600_000)).toBe(false);
  });
});

describe("sign in", () => {
  it("sends TikTok its client_key", () => {
    process.env.TIKTOK_CLIENT_ID = "ck";
    process.env.TIKTOK_CLIENT_SECRET = "cs";
    const u = new URL(signInStart("tiktok").url);
    expect(u.origin + u.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(u.searchParams.get("client_key")).toBe("ck");
    expect(u.searchParams.get("client_id")).toBeNull();
    expect(u.searchParams.get("scope")).toBe("user.info.basic,video.publish");
  });

  it("uses the Google client for YouTube and asks for lasting access", () => {
    expect(signInReady("youtube")).toBe(false);
    process.env.GOOGLE_CLIENT_ID = "g";
    process.env.GOOGLE_CLIENT_SECRET = "s";
    const u = new URL(signInStart("youtube").url);
    expect(u.searchParams.get("client_id")).toBe("g");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/youtube.upload");
    expect(u.searchParams.get("redirect_uri")).toMatch(/\/api\/connect\/oauth\/youtube\/callback$/);
  });

  it("asks Facebook for Page posting and Instagram for publishing", () => {
    process.env.FACEBOOK_CLIENT_ID = "f";
    process.env.FACEBOOK_CLIENT_SECRET = "s";
    process.env.INSTAGRAM_CLIENT_ID = "i";
    process.env.INSTAGRAM_CLIENT_SECRET = "s";
    expect(new URL(signInStart("facebook").url).searchParams.get("scope")).toBe("pages_show_list,pages_manage_posts,pages_read_engagement");
    process.env.FACEBOOK_CONFIG_ID = "99";
    const withConfig = new URL(signInStart("facebook").url).searchParams;
    expect([withConfig.get("config_id"), withConfig.has("scope")]).toEqual(["99", false]);
    delete process.env.FACEBOOK_CONFIG_ID;
    expect(new URL(signInStart("instagram").url).searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish");
  });
});
