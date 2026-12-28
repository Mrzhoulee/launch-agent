import type { ActionPayload, ActionResult, IntegrationId } from "../types";
import { YOUTUBE_TITLE_MAX, youtubeTitle } from "../video-posting";
import { requestJson, ToolError } from "./http";

/**
 * Buffer: one key that publishes to every account the person linked in Buffer.
 * Docs: https://developers.buffer.com
 */

const API = "https://api.buffer.com";
const UPLOADS = "https://uploads.buffer.com/uploads/url";

export type BufferSecrets = { apiKey: string };

type BufferChannel = {
  id: string;
  name: string;
  displayName?: string | null;
  service: string;
  type?: string | null;
  isDisconnected: boolean;
  isLocked: boolean;
  organizationId: string;
};

/** Ignita channels Buffer can publish for, and Buffer's own name for each one. */
const SERVICES: Partial<Record<IntegrationId, string>> = {
  x: "twitter",
  linkedin: "linkedin",
  threads: "threads",
  facebook: "facebook",
  bluesky: "bluesky",
  mastodon: "mastodon",
  instagram: "instagram",
  tiktok: "tiktok",
  youtube: "youtube",
};

export function bufferCanPublish(id: IntegrationId): boolean {
  return Boolean(SERVICES[id]);
}

async function graphql<T>(s: BufferSecrets, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await requestJson<{ data?: T; errors?: Array<{ message: string }> }>("Buffer", API, {
    headers: { authorization: `Bearer ${s.apiKey}` },
    body: { query, variables },
  });
  if (res?.errors?.length) throw new ToolError(`Buffer: ${res.errors[0]!.message}`);
  if (!res?.data) throw new ToolError("Buffer returned no data.");
  return res.data;
}

/** Buffer counts every call against the person's plan, so the account list is reused for a few minutes. */
const channelCache = new Map<string, { at: number; list: BufferChannel[] }>();
const CHANNEL_TTL_MS = 5 * 60_000;

/** Every account linked in Buffer, across the person's organizations. */
export async function bufferChannels(s: BufferSecrets): Promise<BufferChannel[]> {
  const cached = channelCache.get(s.apiKey);
  if (cached && Date.now() - cached.at < CHANNEL_TTL_MS) return cached.list;
  const { account } = await graphql<{ account: { organizations: Array<{ id: string }> } }>(s, "query { account { organizations { id } } }");
  const list: BufferChannel[] = [];
  for (const org of account.organizations) {
    const { channels } = await graphql<{ channels: Array<Omit<BufferChannel, "organizationId">> }>(
      s,
      "query ($input: ChannelsInput!) { channels(input: $input) { id name displayName service type isDisconnected isLocked } }",
      { input: { organizationId: org.id } },
    );
    list.push(...channels.map((c) => ({ ...c, organizationId: org.id })));
  }
  // An empty list is not kept, so linking the first account works right away.
  if (list.length) channelCache.set(s.apiKey, { at: Date.now(), list });
  return list;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Has Buffer fetch an image or video from a public link, and waits until it can be posted. */
async function bufferAsset(s: BufferSecrets, organizationId: string, url: string, filename: string, pollMs: number): Promise<string> {
  let res: Response;
  try {
    res = await fetch(UPLOADS, {
      method: "POST",
      headers: { authorization: `Bearer ${s.apiKey}`, "content-type": "application/json", prefer: "wait=30" },
      body: JSON.stringify({ url, metadata: { filename, organizationId } }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    throw new ToolError(`Buffer could not fetch the file. ${err instanceof Error ? err.message : ""}`.trim());
  }
  const json = (await res.json().catch(() => null)) as { id?: string; status?: string; error?: string } | null;
  if (res.status === 403 && json?.error === "insufficient_scope") {
    throw new ToolError("Your Buffer key cannot upload images or videos. Make a new key with every permission ticked, then connect Buffer again.", 403);
  }
  if (!res.ok || !json?.id) throw new ToolError(`Buffer did not take the file (${res.status}). ${json?.error ?? ""}`.trim(), res.status);

  let status = json.status ?? "ready";
  let pause = pollMs;
  for (let i = 0; status === "processing" && i < 6; i++) {
    await wait(pause);
    pause = Math.min(pause * 2, 60_000);
    const { assets } = await graphql<{ assets: { edges: Array<{ node: { id: string; status: string } }> } }>(
      s,
      "query ($input: AssetsInput!) { assets(input: $input) { edges { node { id status } } } }",
      { input: { organizationId, ids: [json.id] } },
    );
    status = assets.edges.find((e) => e.node.id === json.id)?.node.status ?? status;
  }
  if (status === "failed") throw new ToolError("Buffer could not use that file. Check that the link opens the file itself.");
  if (status === "processing") throw new ToolError("Buffer is still processing the file. Press Try again in a few minutes.");
  return json.id;
}

function metadataFor(channel: IntegrationId, payload: ActionPayload): Record<string, unknown> | undefined {
  switch (channel) {
    case "facebook":
      return { facebook: { type: "post" } };
    case "instagram":
      return { instagram: { type: payload.kind === "clip" ? "reel" : "post", shouldShareToFeed: true } };
    case "youtube":
      return payload.kind === "clip"
        ? {
            youtube: {
              type: "short",
              title: youtubeTitle(payload).slice(0, YOUTUBE_TITLE_MAX),
              categoryId: "22",
              privacy: payload.youtube?.privacy ?? "public",
              madeForKids: Boolean(payload.youtube?.madeForKids),
            },
          }
        : undefined;
    case "tiktok": {
      const t = payload.kind === "clip" ? payload.tiktok : undefined;
      return t?.promotes ? { tiktok: { isBrandOrganic: Boolean(t.yourBrand), isBrandedContent: Boolean(t.brandedContent) } } : undefined;
    }
    default:
      return undefined;
  }
}

/** These need a picture or a video. Without one there is nothing Buffer can post. */
const NEEDS_MEDIA = new Set<IntegrationId>(["instagram", "tiktok", "youtube"]);

/**
 * Publishes one approved item through Buffer. Returns null when Buffer has no
 * account for this channel, or the item has no picture or video and needs one.
 */
export async function bufferPublish(
  s: BufferSecrets,
  channel: IntegrationId,
  payload: ActionPayload,
  imageUrl?: string,
  opts: { pollMs?: number } = {},
): Promise<ActionResult | null> {
  const service = SERVICES[channel];
  const text = payload.kind === "post" || payload.kind === "message" ? payload.text : payload.kind === "clip" ? payload.caption : "";
  if (!service || !text) return null;

  const videoUrl = payload.kind === "clip" ? payload.videoUrl : undefined;
  if (NEEDS_MEDIA.has(channel) && !videoUrl && !(channel === "instagram" && imageUrl)) return null;

  const all = (await bufferChannels(s)).filter((c) => c.service.toLowerCase() === service);
  const account = all.find((c) => !c.isDisconnected && !c.isLocked);
  if (!account) {
    if (all.length) throw new ToolError(`Buffer lost its link to ${all[0]!.displayName || all[0]!.name}. Reconnect that account in Buffer, then press Try again.`);
    return null;
  }

  const pollMs = opts.pollMs ?? 5000;
  const assets = videoUrl
    ? [{ video: { id: await bufferAsset(s, account.organizationId, videoUrl, "clip.mp4", pollMs) } }]
    : imageUrl
      ? [{ image: { id: await bufferAsset(s, account.organizationId, imageUrl, "launch.jpg", pollMs) } }]
      : [];

  // Buffer cannot set who sees a TikTok, so anything but Everyone waits in Buffer for the person to finish.
  const draft = channel === "tiktok" && !(payload.kind === "clip" && payload.tiktok?.privacy === "PUBLIC_TO_EVERYONE");
  // Buffer cannot post to personal Instagram profiles or Facebook groups itself. It reminds the person instead.
  const byHand = (channel === "instagram" && account.type === "profile") || (channel === "facebook" && account.type === "group");
  const metadata = metadataFor(channel, payload);

  const { createPost } = await graphql<{ createPost: { post?: { id: string }; message?: string } }>(
    s,
    "mutation ($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }",
    {
      input: {
        channelId: account.id,
        text,
        schedulingType: byHand ? "notification" : "automatic",
        mode: "shareNow",
        ...(assets.length ? { assets } : {}),
        ...(metadata ? { metadata } : {}),
        ...(draft ? { saveToDraft: true } : {}),
      },
    },
  );
  if (!createPost.post?.id) throw new ToolError(`Buffer did not take the post. ${createPost.message ?? ""}`.trim());

  const where = account.displayName || account.name;
  return {
    externalId: createPost.post.id,
    url: "https://publish.buffer.com",
    note: draft
      ? `Saved as a draft in Buffer for ${where}, because Buffer cannot set who sees a TikTok. Finish it there.`
      : byHand
        ? `Buffer sent a reminder to your phone to post this on ${where}.`
        : `Sent to ${where} through Buffer${videoUrl ? ". A video can take a few minutes to show up." : imageUrl ? " with your image." : "."}`,
  };
}
