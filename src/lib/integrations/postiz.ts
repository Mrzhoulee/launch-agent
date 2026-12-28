import type { ActionPayload, ActionResult, IntegrationId } from "../types";
import { YOUTUBE_TITLE_MAX, youtubeTitle } from "../video-posting";
import { requestJson, ToolError } from "./http";

/**
 * Postiz: one connection that publishes to every social account the team has
 * linked in Postiz. Docs: https://docs.postiz.com/public-api/introduction
 */

const CLOUD_API = "https://api.postiz.com/public/v1";

export type PostizSecrets = { apiKey: string };

type PostizIntegration = { id: string; name?: string; identifier?: string; providerIdentifier?: string; disabled?: boolean };

/** Ignita channels Postiz can publish for, and the Postiz provider ids that match each one. */
export const POSTIZ_PROVIDERS: Partial<Record<IntegrationId, string[]>> = {
  x: ["x"],
  linkedin: ["linkedin", "linkedin-page"],
  threads: ["threads"],
  facebook: ["facebook"],
  bluesky: ["bluesky"],
  mastodon: ["mastodon"],
  instagram: ["instagram", "instagram-standalone"],
  tiktok: ["tiktok"],
  youtube: ["youtube"],
};

/** These channels need a picture or video. Without one the item is saved in Postiz as a draft. */
const NEEDS_MEDIA = new Set<IntegrationId>(["instagram", "tiktok", "youtube"]);

export function postizCanPublish(id: IntegrationId): boolean {
  return Boolean(POSTIZ_PROVIDERS[id]);
}

function apiBase(): string {
  return (process.env.POSTIZ_API_URL || CLOUD_API).replace(/\/+$/, "");
}

/** Postiz allows few API calls an hour, so the account list is reused for a few minutes. */
const accountCache = new Map<string, { at: number; list: PostizIntegration[] }>();
const ACCOUNT_TTL_MS = 5 * 60_000;

export async function postizIntegrations(s: PostizSecrets): Promise<PostizIntegration[]> {
  const cached = accountCache.get(s.apiKey);
  if (cached && Date.now() - cached.at < ACCOUNT_TTL_MS) return cached.list;
  const raw = await requestJson<PostizIntegration[]>("Postiz", `${apiBase()}/integrations`, { headers: { authorization: s.apiKey } });
  const list = Array.isArray(raw) ? raw.filter((i) => !i.disabled) : [];
  accountCache.set(s.apiKey, { at: Date.now(), list });
  return list;
}

export type PostizMedia = { id: string; path: string };

/** Uploads an image to Postiz. Posts reference the returned id and path. */
export async function postizUpload(s: PostizSecrets, bytes: Buffer, mime: string, name: string): Promise<PostizMedia> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), name);
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/upload`, { method: "POST", headers: { authorization: s.apiKey }, body: form, signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new ToolError(`Postiz could not be reached. ${err instanceof Error ? err.message : ""}`.trim());
  }
  const json = (await res.json().catch(() => null)) as { id?: string; path?: string; message?: string } | null;
  if (!res.ok || !json?.id || !json.path) {
    throw new ToolError(`Postiz did not accept the image (${res.status}). ${json?.message ?? ""}`.trim());
  }
  return { id: json.id, path: json.path };
}

/** Has Postiz fetch the clip's video. It takes MP4 files from a public link. */
async function postizVideo(s: PostizSecrets, url: string): Promise<PostizMedia> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/upload-from-url`, {
      method: "POST",
      headers: { authorization: s.apiKey, "content-type": "application/json" },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (err) {
    throw new ToolError(`Postiz could not fetch the video. ${err instanceof Error ? err.message : ""}`.trim());
  }
  const json = (await res.json().catch(() => null)) as { id?: string; path?: string; message?: string } | null;
  if (!res.ok || !json?.id || !json.path) {
    throw new ToolError(`Postiz did not take the video (${res.status}). Use a direct link to an MP4 file. ${typeof json?.message === "string" ? json.message : ""}`.trim());
  }
  return { id: json.id, path: json.path };
}

function providerOf(i: PostizIntegration): string {
  return (i.identifier ?? i.providerIdentifier ?? "").toLowerCase();
}

function settingsFor(provider: string, payload: ActionPayload): Record<string, unknown> {
  const base = { __type: provider };
  switch (provider) {
    case "x":
      return { ...base, who_can_reply_post: "everyone" };
    case "instagram":
    case "instagram-standalone":
      return { ...base, post_type: "post" };
    case "tiktok": {
      const t = payload.kind === "clip" ? (payload.tiktok ?? {}) : {};
      return {
        ...base,
        // A draft without a choice stays private until someone picks in Postiz.
        privacy_level: t.privacy ?? "SELF_ONLY",
        duet: Boolean(t.duet),
        stitch: Boolean(t.stitch),
        comment: Boolean(t.comment),
        autoAddMusic: "no",
        brand_content_toggle: Boolean(t.promotes && t.brandedContent),
        brand_organic_toggle: Boolean(t.promotes && t.yourBrand),
        content_posting_method: "DIRECT_POST",
      };
    }
    case "youtube": {
      if (payload.kind !== "clip") return { ...base, type: "public", title: "Launch" };
      return {
        ...base,
        type: payload.youtube?.privacy ?? "public",
        title: youtubeTitle(payload).slice(0, YOUTUBE_TITLE_MAX),
        selfDeclaredMadeForKids: payload.youtube?.madeForKids ? "yes" : "no",
      };
    }
    default:
      return base;
  }
}

function textOf(payload: ActionPayload): string {
  if (payload.kind === "post" || payload.kind === "message") return payload.text;
  if (payload.kind === "clip") return payload.caption;
  return "";
}

/**
 * Publishes one approved item through Postiz. Text posts and clips with a video
 * link go out now. Clips without a video are saved as Postiz drafts with the
 * caption filled in. Returns null when Postiz has no account for this channel.
 */
export async function postizPublish(
  s: PostizSecrets,
  channel: IntegrationId,
  payload: ActionPayload,
  image?: () => Promise<PostizMedia>,
): Promise<ActionResult | null> {
  const wanted = POSTIZ_PROVIDERS[channel];
  if (!wanted) return null;
  const text = textOf(payload);
  if (!text) return null;

  const accounts = await postizIntegrations(s);
  const account = wanted.map((p) => accounts.find((a) => providerOf(a) === p)).find(Boolean);
  if (!account) return null;

  const provider = providerOf(account);
  const picture = image ? await image() : null;
  // TikTok videos only go live with the audience the person picked.
  const videoUrl = payload.kind === "clip" && (channel !== "tiktok" || payload.tiktok?.privacy) ? payload.videoUrl : undefined;
  const video = videoUrl ? await postizVideo(s, videoUrl) : null;
  const media = video ?? picture;
  const draft = NEEDS_MEDIA.has(channel) && !video && !(channel === "instagram" && payload.kind === "post" && picture);
  const res = await requestJson<{ postId: string; integration: string }[]>("Postiz", `${apiBase()}/posts`, {
    headers: { authorization: s.apiKey },
    body: {
      type: draft ? "draft" : "now",
      date: new Date().toISOString(),
      shortLink: false,
      tags: [],
      posts: [{ integration: { id: account.id }, value: [{ content: text, image: media ? [media] : [] }], settings: settingsFor(provider, payload) }],
    },
  });
  const postId = Array.isArray(res) ? res[0]?.postId : undefined;
  const where = account.name ? `${account.name} on ${provider}` : provider;
  return {
    externalId: postId,
    url: "https://platform.postiz.com/launches",
    note: draft
      ? `Saved as a Postiz draft for ${where}. Add the video there and publish.`
      : video
        ? `Video sent to ${where} through Postiz. It can take a few minutes to show up.`
        : `Posted to ${where} through Postiz${picture ? " with your image" : ""}.`,
  };
}
