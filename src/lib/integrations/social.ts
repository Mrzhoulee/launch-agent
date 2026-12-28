import { META_VERSION } from "./meta";
import { videoUrlAllowed } from "../video-link";
import { TIKTOK_PRIVACY, type TikTokPrivacy, type TikTokSettings, type YouTubePrivacy } from "../types";
import { requestJson, ToolError } from "./http";

export { videoUrlAllowed };

/**
 * Posting to Facebook Pages, Instagram, Threads, TikTok and YouTube through each
 * platform's official API, with the account the customer signed in with.
 * No browser automation and no unofficial endpoints, so accounts stay safe.
 */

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
    const known = TIKTOK_FAILS[r.error.code];
    if (known) throw new ToolError(known);
    if (r.error.code === "reached_active_user_cap") throw new ToolError("TikTok only lets a few people a day post through Ignita until its TikTok app passes review. Try again tomorrow.");
    if (r.error.code === "unaudited_client_can_only_post_to_private_accounts") {
      throw new ToolError("TikTok only lets Ignita post to private accounts until Ignita's TikTok app passes review.");
    }
    throw new ToolError(`TikTok could not ${what}. ${r.error.message ?? r.error.code}`.trim());
  }
  if (!r.data) throw new ToolError(`TikTok could not ${what}.`);
  return r.data;
}

/** Public posting needs TikTok's audit. Until then TikTok only takes private videos from Ignita. */
export function tiktokAudited(): boolean {
  return (process.env.TIKTOK_AUDITED ?? "").toLowerCase() === "true";
}

/** What TikTok says about the account right now. TikTok wants it read before every post. */
export type TikTokCreator = {
  nickname: string;
  username: string;
  privacyOptions: TikTokPrivacy[];
  commentOff: boolean;
  duetOff: boolean;
  stitchOff: boolean;
  maxSeconds: number | null;
};

type CreatorInfo = {
  creator_nickname?: string;
  creator_username?: string;
  privacy_level_options?: string[];
  max_video_post_duration_sec?: number;
  comment_disabled?: boolean;
  duet_disabled?: boolean;
  stitch_disabled?: boolean;
};

export async function tiktokCreator(token: string): Promise<TikTokCreator> {
  const c = tiktokCheck(
    await requestJson<TikTokEnvelope<CreatorInfo>>("TikTok", `${TIKTOK}/post/publish/creator_info/query/`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: {},
    }),
    "read the account",
  );
  return {
    nickname: c.creator_nickname ?? "",
    username: c.creator_username ?? "",
    privacyOptions: TIKTOK_PRIVACY.filter((p) => (c.privacy_level_options ?? []).includes(p)),
    commentOff: Boolean(c.comment_disabled),
    duetOff: Boolean(c.duet_disabled),
    stitchOff: Boolean(c.stitch_disabled),
    maxSeconds: c.max_video_post_duration_sec || null,
  };
}

/** Length of an MP4 or MOV in seconds, from its header. Null when the file does not say. */
export function videoSeconds(bytes: Buffer): number | null {
  // The movie header sits inside "moov", which can be at the start or the end of the file.
  const moov = bytes.lastIndexOf("moov");
  const at = moov < 0 ? -1 : bytes.indexOf("mvhd", moov);
  if (at < 0) return null;
  const version = bytes[at + 4];
  const wide = version === 1;
  const scaleAt = at + (wide ? 24 : 16);
  if (scaleAt + (wide ? 12 : 8) > bytes.length) return null;
  const scale = bytes.readUInt32BE(scaleAt);
  const length = wide ? Number(bytes.readBigUInt64BE(scaleAt + 4)) : bytes.readUInt32BE(scaleAt + 4);
  return scale > 0 && length > 0 ? length / scale : null;
}

const TIKTOK_FAILS: Record<string, string> = {
  file_format_check_failed: "TikTok cannot use this file. Export it as an MP4.",
  duration_check_failed: "The video is too long or too short for TikTok.",
  frame_rate_check_failed: "TikTok cannot use this frame rate. Export it at 30 frames per second.",
  picture_size_check_failed: "TikTok cannot use this picture size. Export it at 1080 by 1920.",
  auth_removed: "Ignita's access to TikTok was removed. Sign in to TikTok again in Tools.",
  spam_risk_too_many_posts: "TikTok says this account posted too many videos today. Post it from the TikTok app, or try again tomorrow.",
  spam_risk_user_banned_from_posting: "TikTok does not let this account post right now.",
  spam_risk_text: "TikTok thinks the caption looks like spam. Change it and try again.",
  spam_risk: "TikTok thinks this post looks like spam, so it did not publish it.",
};

/** Asks TikTok how the upload is doing. Null when TikTok does not answer, since the video may still go live. */
async function tiktokStatus(token: string, publishId: string): Promise<{ status: string; reason: string; postId: string | null } | null> {
  try {
    const res = await fetch(`${TIKTOK}/post/publish/status/fetch/`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ publish_id: publishId }),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) return null;
    const data = (JSON.parse(text) as TikTokEnvelope<{ status?: string; fail_reason?: string }>).data;
    // Post ids are longer than JavaScript numbers can hold, so they are read as text. TikTok spells the field this way.
    const postId = text.match(/"publicaly_available_post_id"\s*:\s*\[\s*"?(\d+)/)?.[1] ?? null;
    return data?.status ? { status: data.status, reason: data.fail_reason ?? "", postId } : null;
  } catch {
    return null;
  }
}

/** Posts one video with exactly what the person picked. Nothing is chosen for them. */
export async function tiktokPublish(
  token: string,
  caption: string,
  settings: TikTokSettings | undefined,
  video: { bytes: Buffer; mime: string },
  opts: { pollMs?: number; polls?: number } = {},
): Promise<{ publishId: string; privacy: TikTokPrivacy; live: boolean; url: string }> {
  const privacy = settings?.privacy;
  if (!privacy) throw new ToolError("Choose who can see this video on TikTok first.");
  const creator = await tiktokCreator(token);
  if (!creator.privacyOptions.includes(privacy)) throw new ToolError("This TikTok account no longer offers the audience you picked. Choose again.");
  const seconds = videoSeconds(video.bytes);
  if (creator.maxSeconds && seconds && seconds > creator.maxSeconds) {
    throw new ToolError(`This video is ${Math.ceil(seconds)} seconds long. This TikTok account can post up to ${creator.maxSeconds} seconds.`);
  }
  const promotes = Boolean(settings?.promotes);
  const auth = { authorization: `Bearer ${token}` };
  const { chunkSize, count } = tiktokChunks(video.bytes.length);
  const init = tiktokCheck(
    await requestJson<TikTokEnvelope<{ publish_id: string; upload_url?: string }>>("TikTok", `${TIKTOK}/post/publish/video/init/`, {
      headers: auth,
      body: {
        post_info: {
          title: caption,
          privacy_level: privacy,
          disable_comment: creator.commentOff || !settings?.comment,
          disable_duet: creator.duetOff || !settings?.duet,
          disable_stitch: creator.stitchOff || !settings?.stitch,
          brand_organic_toggle: promotes && Boolean(settings?.yourBrand),
          brand_content_toggle: promotes && Boolean(settings?.brandedContent),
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

  const profile = creator.username ? `https://www.tiktok.com/@${creator.username}` : "https://www.tiktok.com/";
  for (let i = 0; i < (opts.polls ?? 8); i++) {
    await wait(opts.pollMs ?? 5000);
    const now = await tiktokStatus(token, init.publish_id);
    if (now?.status === "FAILED") throw new ToolError(TIKTOK_FAILS[now.reason] ?? `TikTok could not publish the video. ${now.reason}`.trim());
    if (now?.status === "PUBLISH_COMPLETE") {
      return { publishId: init.publish_id, privacy, live: true, url: now.postId && creator.username ? `${profile}/video/${now.postId}` : profile };
    }
  }
  return { publishId: init.publish_id, privacy, live: false, url: profile };
}

// YouTube (Data API v3, resumable upload)

export async function youtubeUpload(token: string, meta: { title: string; description: string; privacy: YouTubePrivacy; madeForKids: boolean }, video: { bytes: Buffer; mime: string }): Promise<{ id: string; url: string }> {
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
        snippet: { title: meta.title, description: meta.description, categoryId: "22" },
        status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: meta.madeForKids },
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
