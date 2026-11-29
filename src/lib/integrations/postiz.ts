import type { ActionPayload, ActionResult, IntegrationId } from "../types";
import { requestJson } from "./http";

/**
 * Postiz: one connection that publishes to every social account the team has
 * linked in Postiz. Docs: https://docs.postiz.com/public-api/introduction
 */

const CLOUD_API = "https://api.postiz.com/public/v1";

export type PostizSecrets = { apiKey: string };

type PostizIntegration = { id: string; name?: string; identifier?: string; providerIdentifier?: string; disabled?: boolean };

/** Launch Agent channels Postiz can publish for, and the Postiz provider ids that match each one. */
export const POSTIZ_PROVIDERS: Partial<Record<IntegrationId, string[]>> = {
  x: ["x"],
  linkedin: ["linkedin", "linkedin-page"],
  threads: ["threads"],
  facebook: ["facebook"],
  bluesky: ["bluesky"],
  instagram: ["instagram", "instagram-standalone"],
  tiktok: ["tiktok"],
  youtube: ["youtube"],
};

/** Video channels need the clip attached in Postiz, so their drafts land there as drafts. */
const NEEDS_MEDIA = new Set<IntegrationId>(["instagram", "tiktok", "youtube"]);

export function postizCanPublish(id: IntegrationId): boolean {
  return Boolean(POSTIZ_PROVIDERS[id]);
}

function apiBase(): string {
  return (process.env.POSTIZ_API_URL || CLOUD_API).replace(/\/+$/, "");
}

export async function postizIntegrations(s: PostizSecrets): Promise<PostizIntegration[]> {
  const list = await requestJson<PostizIntegration[]>("Postiz", `${apiBase()}/integrations`, { headers: { authorization: s.apiKey } });
  return Array.isArray(list) ? list.filter((i) => !i.disabled) : [];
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
    case "tiktok":
      return {
        ...base,
        privacy_level: "PUBLIC_TO_EVERYONE",
        duet: false,
        stitch: false,
        comment: true,
        autoAddMusic: "no",
        brand_content_toggle: false,
        brand_organic_toggle: false,
        content_posting_method: "DIRECT_POST",
      };
    case "youtube":
      return { ...base, type: "public", title: payload.kind === "clip" ? payload.hook.slice(0, 100) : "Launch" };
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
 * Publishes one approved item through Postiz. Text posts go out now. Clips for
 * video channels are saved as Postiz drafts with the caption filled in, ready
 * for the video. Returns null when Postiz has no account for this channel.
 */
export async function postizPublish(s: PostizSecrets, channel: IntegrationId, payload: ActionPayload): Promise<ActionResult | null> {
  const wanted = POSTIZ_PROVIDERS[channel];
  if (!wanted) return null;
  const text = textOf(payload);
  if (!text) return null;

  const accounts = await postizIntegrations(s);
  const account = wanted.map((p) => accounts.find((a) => providerOf(a) === p)).find(Boolean);
  if (!account) return null;

  const provider = providerOf(account);
  const draft = NEEDS_MEDIA.has(channel);
  const res = await requestJson<{ postId: string; integration: string }[]>("Postiz", `${apiBase()}/posts`, {
    headers: { authorization: s.apiKey },
    body: {
      type: draft ? "draft" : "now",
      date: new Date().toISOString(),
      shortLink: false,
      tags: [],
      posts: [{ integration: { id: account.id }, value: [{ content: text, image: [] }], settings: settingsFor(provider, payload) }],
    },
  });
  const postId = Array.isArray(res) ? res[0]?.postId : undefined;
  const where = account.name ? `${account.name} on ${provider}` : provider;
  return {
    externalId: postId,
    url: "https://platform.postiz.com/launches",
    note: draft ? `Saved as a Postiz draft for ${where}. Add the video there and publish.` : `Posted to ${where} through Postiz.`,
  };
}
