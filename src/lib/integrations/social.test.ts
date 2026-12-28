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
  tiktokPrivacy,
  tiktokPublish,
  videoUrlAllowed,
  youtubeTitle,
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

  it("posts privately until the app passes TikTok's audit", () => {
    const options = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"];
    expect(tiktokPrivacy(options)).toBe("SELF_ONLY");
    process.env.TIKTOK_AUDITED = "true";
    expect(tiktokPrivacy(options)).toBe("PUBLIC_TO_EVERYONE");
  });

  it("asks for the creator's options, starts the upload and sends the file", async () => {
    reply({ data: { privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], comment_disabled: false }, error: { code: "ok" } });
    reply({ data: { publish_id: "p1", upload_url: "https://open-upload.tiktokapis.com/u/1" }, error: { code: "ok" } });
    replies.push(() => new Response(null, { status: 201 }));
    const video = { bytes: Buffer.alloc(4096, 1), mime: "video/mp4" };
    const r = await tiktokPublish("tok", "Caption #launch", video);
    expect(calls[0]!.url).toBe("https://open.tiktokapis.com/v2/post/publish/creator_info/query/");
    expect(calls[1]!.body).toMatchObject({
      post_info: { title: "Caption #launch", privacy_level: "SELF_ONLY" },
      source_info: { source: "FILE_UPLOAD", video_size: 4096, chunk_size: 4096, total_chunk_count: 1 },
    });
    expect(calls[2]!.method).toBe("PUT");
    expect(calls[2]!.headers["content-range"]).toBe("bytes 0-4095/4096");
    expect(r).toEqual({ publishId: "p1", privacy: "SELF_ONLY" });
  });

  it("explains the private only rule in plain words", async () => {
    reply({ data: { privacy_level_options: ["SELF_ONLY"] }, error: { code: "ok" } });
    reply({ error: { code: "unaudited_client_can_only_post_to_private_accounts", message: "x" } });
    await expect(tiktokPublish("tok", "c", { bytes: Buffer.alloc(2048), mime: "video/mp4" })).rejects.toThrow(/passes review/);
  });
});

describe("YouTube", () => {
  it("starts a resumable upload, then sends the video", async () => {
    replies.push(() => new Response(null, { status: 200, headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc" } }));
    reply({ id: "vid1" });
    const r = await youtubeUpload("tok", { title: "Launch #Shorts", description: "Out now" }, { bytes: Buffer.alloc(2048), mime: "video/mp4" });
    expect(calls[0]!.url).toContain("uploadType=resumable");
    expect(calls[0]!.headers["x-upload-content-length"]).toBe("2048");
    expect(calls[0]!.body).toMatchObject({ snippet: { title: "Launch #Shorts", description: "Out now" }, status: { privacyStatus: "public" } });
    expect(calls[1]!.url).toBe("https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc");
    expect(calls[1]!.method).toBe("PUT");
    expect(r.url).toBe("https://www.youtube.com/shorts/vid1");
  });

  it("keeps titles inside YouTube's 100 characters and marks them as Shorts", () => {
    const t = youtubeTitle("a".repeat(300));
    expect(t.length).toBeLessThanOrEqual(100);
    expect(t.endsWith("#Shorts")).toBe(true);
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
    expect(new URL(signInStart("instagram").url).searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish");
  });
});
