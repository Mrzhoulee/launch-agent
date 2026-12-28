import { videoUrlAllowed } from "../video-link";
import { requestJson, ToolError } from "./http";

export { videoUrlAllowed };

/**
 * Posting to Facebook Pages, Instagram, Threads, TikTok and YouTube through each
 * platform's official API, with the account the customer signed in with.
 * No browser automation and no unofficial endpoints, so accounts stay safe.
 */

const META_VERSION = "v25.0";
const FB = `https://graph.facebook.com/${META_VERSION}`;
const IG = `https://graph.instagram.com/${META_VERSION}`;
const THREADS = "https://graph.threads.net/v1.0";
const TIKTOK = "https://open.tiktokapis.com/v2";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type FacebookSecrets = { pageId: string; pageToken: string; pageName: string };
export type InstagramSecrets = { accessToken: string; expiresAt?: number; userId: string; username: string };
export type ThreadsSecrets = { accessToken: string; expiresAt?: number; userId: string; username: string };
export type TikTokSecrets = { accessToken: string; refreshToken?: string; expiresAt?: number; openId: string; name: string };
export type YouTubeSecrets = { accessToken: string; refreshToken?: string; expiresAt?: number };

// Facebook Pages

export async function facebookPost(s: FacebookSecrets, text: string, imageUrl?: string): Promise<{ id: string; url: string }> {
  const r: { id?: string; post_id?: string } = imageUrl
    ? await requestJson("Facebook", `${FB}/${s.pageId}/photos`, {
        form: { url: imageUrl, caption: text, published: "true", access_token: s.pageToken },
      })
    : await requestJson("Facebook", `${FB}/${s.pageId}/feed`, { form: { message: text, access_token: s.pageToken } });
  const id = r.post_id || r.id;
  if (!id) throw new ToolError("Facebook did not return the new post.");
  return { id, url: `https://www.facebook.com/${id}` };
}

// Instagram (Instagram API with Instagram Login, professional accounts)

async function igWaitReady(token: string, containerId: string, tries: number, everyMs: number): Promise<void> {
  for (let i = 0; i < tries; i++) {
    const r = await requestJson<{ status_code?: string }>("Instagram", `${IG}/${containerId}?fields=status_code`, { headers: { authorization: `Bearer ${token}` } });
    if (r.status_code === "FINISHED") return;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new ToolError("Instagram could not process the media. Check the image or video and try again.");
    await wait(everyMs);
  }
  throw new ToolError("Instagram is still processing the video. Press Try again in a few minutes.");
}

/** Posts a photo, or a reel when videoUrl is given. Instagram needs one of the two. */
export async function instagramPublish(
  s: InstagramSecrets,
  token: string,
  caption: string,
  media: { imageUrl?: string; videoUrl?: string },
  opts: { pollMs?: number } = {},
): Promise<{ id: string; url: string }> {
  if (!media.imageUrl && !media.videoUrl) throw new ToolError("Instagram needs an image or a video.");
  const auth = { authorization: `Bearer ${token}` };
  const form: Record<string, string> = media.videoUrl
    ? { media_type: "REELS", video_url: media.videoUrl, caption, share_to_feed: "true" }
    : { image_url: media.imageUrl!, caption };
  const container = await requestJson<{ id: string }>("Instagram", `${IG}/${s.userId}/media`, { headers: auth, form });
  await igWaitReady(token, container.id, media.videoUrl ? 40 : 10, opts.pollMs ?? (media.videoUrl ? 5000 : 2000));
  const post = await requestJson<{ id: string }>("Instagram", `${IG}/${s.userId}/media_publish`, { headers: auth, form: { creation_id: container.id } });
  let url = `https://www.instagram.com/${s.username}/`;
  try {
    const link = await requestJson<{ permalink?: string }>("Instagram", `${IG}/${post.id}?fields=permalink`, { headers: auth });
    if (link.permalink) url = link.permalink;
  } catch {
    // The post is live; the link is a nicety.
  }
  return { id: post.id, url };
}

// Threads

export async function threadsPost(s: ThreadsSecrets, token: string, text: string, imageUrl?: string, opts: { pollMs?: number } = {}): Promise<{ id: string; url: string }> {
  const auth = { authorization: `Bearer ${token}` };
  const form: Record<string, string> = imageUrl ? { media_type: "IMAGE", image_url: imageUrl, text } : { media_type: "TEXT", text };
  const container = await requestJson<{ id: string }>("Threads", `${THREADS}/${s.userId}/threads`, { headers: auth, form });
  if (imageUrl) {
    for (let i = 0; ; i++) {
      const st = await requestJson<{ status?: string; error_message?: string }>("Threads", `${THREADS}/${container.id}?fields=status,error_message`, { headers: auth });
      if (st.status === "FINISHED") break;
      if (st.status === "ERROR" || st.status === "EXPIRED") throw new ToolError(`Threads could not process the image. ${st.error_message ?? ""}`.trim());
      if (i >= 15) throw new ToolError("Threads is still processing the image. Press Try again in a minute.");
      await wait(opts.pollMs ?? 2000);
    }
  }
  const post = await requestJson<{ id: string }>("Threads", `${THREADS}/${s.userId}/threads_publish`, { headers: auth, form: { creation_id: container.id } });
  let url = `https://www.threads.net/@${s.username}`;
  try {
    const link = await requestJson<{ permalink?: string }>("Threads", `${THREADS}/${post.id}?fields=permalink`, { headers: auth });
    if (link.permalink) url = link.permalink;
  } catch {
    // The post is live; the link is a nicety.
  }
  return { id: post.id, url };
}

// Videos for TikTok and YouTube

export const MAX_VIDEO_BYTES = 250 * 1024 * 1024;

/** Downloads the clip's video so it can be uploaded to TikTok or YouTube. */
export async function downloadVideo(url: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!videoUrlAllowed(url)) throw new ToolError("The video link must be a public https link to the video file.");
  let res: Response;
  try {
    res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
  } catch (err) {
    throw new ToolError(`The video could not be downloaded. ${err instanceof Error ? err.message : ""}`.trim());
  }
  if (!res.ok) throw new ToolError(`The video link returned ${res.status}. Use a link that downloads the file itself.`);
  if (res.url && !videoUrlAllowed(res.url)) throw new ToolError("The video link must be a public https link to the video file.");
  const mime = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (mime && !mime.startsWith("video/") && mime !== "application/octet-stream" && mime !== "binary/octet-stream") {
    throw new ToolError("That link opens a page, not a video file. Use a direct link to the MP4 or MOV file.");
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_VIDEO_BYTES) throw new ToolError("That video is over 250 MB. Export a smaller file.");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_VIDEO_BYTES) throw new ToolError("That video is over 250 MB. Export a smaller file.");
  if (bytes.length < 1024) throw new ToolError("The video link returned an empty file.");
  return { bytes, mime: mime.startsWith("video/") ? mime : "video/mp4" };
}

// TikTok (Content Posting API, direct post)

/** How TikTok wants a file cut: one piece up to 64 MB, otherwise 10 MB pieces with the rest on the last. */
export function tiktokChunks(size: number): { chunkSize: number; count: number } {
  if (size <= 64 * 1024 * 1024) return { chunkSize: size, count: 1 };
  const chunkSize = 10 * 1024 * 1024;
  return { chunkSize, count: Math.floor(size / chunkSize) };
}

type TikTokEnvelope<T> = { data?: T; error?: { code?: string; message?: string } };

function tiktokCheck<T>(r: TikTokEnvelope<T>, what: string): T {
  if (r.error?.code && r.error.code !== "ok") {
    if (r.error.code === "unaudited_client_can_only_post_to_private_accounts") {
      throw new ToolError("TikTok only lets Ignita post to private accounts until Ignita's TikTok app passes review.");
    }
    throw new ToolError(`TikTok could not ${what}. ${r.error.message ?? r.error.code}`.trim());
  }
  if (!r.data) throw new ToolError(`TikTok could not ${what}.`);
  return r.data;
}

/** Public posting needs TikTok's audit. Until then posts are private, visible only to the account owner. */
export function tiktokPrivacy(options: string[]): string {
  const audited = (process.env.TIKTOK_AUDITED ?? "").toLowerCase() === "true";
  if (audited && options.includes("PUBLIC_TO_EVERYONE")) return "PUBLIC_TO_EVERYONE";
  if (options.includes("SELF_ONLY")) return "SELF_ONLY";
  return options[0] ?? "SELF_ONLY";
}

export async function tiktokPublish(token: string, caption: string, video: { bytes: Buffer; mime: string }): Promise<{ publishId: string; privacy: string }> {
  const auth = { authorization: `Bearer ${token}` };
  const creator = tiktokCheck(
    await requestJson<TikTokEnvelope<{ privacy_level_options?: string[]; max_video_post_duration_sec?: number; comment_disabled?: boolean; duet_disabled?: boolean; stitch_disabled?: boolean }>>(
      "TikTok",
      `${TIKTOK}/post/publish/creator_info/query/`,
      { method: "POST", headers: auth, body: {} },
    ),
    "read the account",
  );
  const privacy = tiktokPrivacy(creator.privacy_level_options ?? []);
  const { chunkSize, count } = tiktokChunks(video.bytes.length);
  const init = tiktokCheck(
    await requestJson<TikTokEnvelope<{ publish_id: string; upload_url?: string }>>("TikTok", `${TIKTOK}/post/publish/video/init/`, {
      headers: auth,
      body: {
        post_info: {
          title: caption.slice(0, 2200),
          privacy_level: privacy,
          disable_comment: Boolean(creator.comment_disabled),
          disable_duet: Boolean(creator.duet_disabled),
          disable_stitch: Boolean(creator.stitch_disabled),
        },
        source_info: { source: "FILE_UPLOAD", video_size: video.bytes.length, chunk_size: chunkSize, total_chunk_count: count },
      },
    }),
    "start the upload",
  );
  if (!init.upload_url) throw new ToolError("TikTok did not give an upload link.");

  const total = video.bytes.length;
  for (let i = 0; i < count; i++) {
    const start = i * chunkSize;
    const end = i === count - 1 ? total : start + chunkSize;
    const part = video.bytes.subarray(start, end);
    let res: Response;
    try {
      res = await fetch(init.upload_url, {
        method: "PUT",
        headers: { "content-type": video.mime, "content-length": String(part.length), "content-range": `bytes ${start}-${end - 1}/${total}` },
        body: new Uint8Array(part),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (err) {
      throw new ToolError(`The upload to TikTok stopped. ${err instanceof Error ? err.message : ""}`.trim());
    }
    if (res.status !== 201 && res.status !== 206 && !res.ok) throw new ToolError(`TikTok did not take the video (${res.status}).`);
  }
  return { publishId: init.publish_id, privacy };
}

// YouTube (Data API v3, resumable upload)

export function youtubeTitle(hook: string): string {
  const clean = hook.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  const base = clean.length > 90 ? `${clean.slice(0, 89).trimEnd()}…` : clean;
  return `${base || "New video"} #Shorts`.slice(0, 100);
}

export async function youtubeUpload(token: string, meta: { title: string; description: string }, video: { bytes: Buffer; mime: string }): Promise<{ id: string; url: string }> {
  let start: Response;
  try {
    start = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-length": String(video.bytes.length),
        "x-upload-content-type": video.mime,
      },
      body: JSON.stringify({
        snippet: { title: meta.title, description: meta.description.replace(/[<>]/g, "").slice(0, 5000), categoryId: "22" },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new ToolError(`YouTube could not be reached. ${err instanceof Error ? err.message : ""}`.trim());
  }
  if (start.status === 401) throw new ToolError("YouTube no longer accepts the connection. Sign in to YouTube again in Tools.");
  const location = start.headers.get("location");
  if (!start.ok || !location) throw new ToolError(`YouTube did not start the upload (${start.status}). ${(await start.text()).slice(0, 200)}`.trim());

  let done: Response;
  try {
    done = await fetch(location, {
      method: "PUT",
      headers: { "content-type": video.mime, "content-length": String(video.bytes.length) },
      body: new Uint8Array(video.bytes),
      signal: AbortSignal.timeout(240_000),
    });
  } catch (err) {
    throw new ToolError(`The upload to YouTube stopped. ${err instanceof Error ? err.message : ""}`.trim());
  }
  const json = (await done.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
  if (!done.ok || !json?.id) throw new ToolError(`YouTube did not take the video (${done.status}). ${json?.error?.message ?? ""}`.trim());
  return { id: json.id, url: `https://www.youtube.com/shorts/${json.id}` };
}
