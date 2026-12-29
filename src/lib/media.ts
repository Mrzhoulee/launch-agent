import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "./db";
import { actions, media, type MediaRow } from "./db/schema";
import { postizUpload, type PostizMedia, type PostizSecrets } from "./integrations/postiz";
import type { ActionAsset, ActionKind, IntegrationId, MediaSize } from "./types";

/**
 * Images sent to Claude from Post images. The newest image for a launch goes on
 * that launch's social posts, at the size that fits each channel.
 */

export const MEDIA_SPECS: Record<MediaSize, { width: number; height: number; label: string }> = {
  social: { width: 1600, height: 900, label: "Wide image" },
  linkedin: { width: 1200, height: 627, label: "LinkedIn image" },
  instagram: { width: 1080, height: 1350, label: "Instagram image" },
};

/** Channels whose posts carry an image, and the size each one uses. */
const CHANNEL_SIZE: Partial<Record<IntegrationId, MediaSize>> = {
  x: "social",
  threads: "social",
  bluesky: "social",
  mastodon: "social",
  pinterest: "instagram",
  facebook: "social",
  linkedin: "linkedin",
  instagram: "instagram",
};

export const MAX_IMAGE_BYTES = 2_000_000;

export function sizeForChannel(channel: IntegrationId, kind: ActionKind): MediaSize | null {
  return kind === "post" ? (CHANNEL_SIZE[channel] ?? null) : null;
}

export type LatestImage = { groupId: string; description: string; bySize: Map<MediaSize, { id: string }> };

/** The newest image group sent for a launch, without the image bytes. */
export async function latestImage(db: Db, launchId: string): Promise<LatestImage | null> {
  // A Canva design belongs to one post, so it never becomes the launch's image.
  const [newest] = await db
    .select({ groupId: media.groupId })
    .from(media)
    .where(and(eq(media.launchId, launchId), ne(media.size, "design")))
    .orderBy(desc(media.createdAt))
    .limit(1);
  if (!newest) return null;
  const rows = await db
    .select({ id: media.id, size: media.size, description: media.description })
    .from(media)
    .where(eq(media.groupId, newest.groupId));
  return {
    groupId: newest.groupId,
    description: rows.find((r) => r.description)?.description ?? "",
    bySize: new Map(rows.flatMap((r) => (r.size === "design" ? [] : [[r.size, { id: r.id }] as const]))),
  };
}

export function imageAsset(image: LatestImage | null, channel: IntegrationId, kind: ActionKind): ActionAsset | null {
  const size = sizeForChannel(channel, kind);
  const file = size && image?.bySize.get(size);
  return file && size ? { type: "image", id: file.id, url: `/api/media/${file.id}`, label: MEDIA_SPECS[size].label } : null;
}

/** Puts the launch's newest image on every post still waiting for approval, replacing any older image. A photo a person sends wins over a design. */
export async function attachToPendingPosts(db: Db, workspaceId: string, launchId: string): Promise<number> {
  const image = await latestImage(db, launchId);
  const pending = await db
    .select({ id: actions.id, integrationId: actions.integrationId, kind: actions.kind, assets: actions.assets })
    .from(actions)
    .where(and(eq(actions.workspaceId, workspaceId), eq(actions.launchId, launchId), inArray(actions.status, ["pending", "approved"])));
  let count = 0;
  for (const a of pending) {
    const asset = imageAsset(image, a.integrationId, a.kind);
    // With no launch image, a post keeps the Canva design made for it.
    const others = a.assets.filter((x) => x.type !== "image" || (!asset && x.from === "canva"));
    const next = asset ? [...others, asset] : others;
    if (JSON.stringify(next) === JSON.stringify(a.assets)) continue;
    await db.update(actions).set({ assets: next }).where(eq(actions.id, a.id));
    if (asset) count++;
  }
  return count;
}

export async function mediaFile(db: Db, workspaceId: string, id: string): Promise<MediaRow | null> {
  const [row] = await db.select().from(media).where(and(eq(media.id, id), eq(media.workspaceId, workspaceId))).limit(1);
  return row ?? null;
}

/** Images sent for these launches, one entry per send, newest first. */
export async function sentImages(db: Db, workspaceId: string) {
  const rows = await db
    .select({ id: media.id, groupId: media.groupId, launchId: media.launchId, size: media.size, description: media.description, createdAt: media.createdAt })
    .from(media)
    .where(and(eq(media.workspaceId, workspaceId), ne(media.size, "design")))
    .orderBy(desc(media.createdAt));
  const groups = new Map<string, { groupId: string; launchId: string; previewId: string; description: string; createdAt: Date }>();
  for (const r of rows) {
    const g = groups.get(r.groupId) ?? { groupId: r.groupId, launchId: r.launchId, previewId: r.id, description: r.description, createdAt: r.createdAt };
    if (r.size === "social") g.previewId = r.id;
    if (!g.description && r.description) g.description = r.description;
    groups.set(r.groupId, g);
  }
  return [...groups.values()];
}

/** The image's copy in Postiz, uploading it the first time it is needed. */
export async function postizImage(db: Db, workspaceId: string, s: PostizSecrets, mediaId: string): Promise<PostizMedia> {
  const row = await mediaFile(db, workspaceId, mediaId);
  if (!row) throw new Error("The image for this post was removed. Send one again from Post images, or approve the post without it.");
  if (row.postizId && row.postizPath) return { id: row.postizId, path: row.postizPath };
  const uploaded = await postizUpload(s, Buffer.from(row.data, "base64"), row.mime, `launch-${row.size}.${row.mime === "image/png" ? "png" : "jpg"}`);
  await db.update(media).set({ postizId: uploaded.id, postizPath: uploaded.path }).where(eq(media.id, row.id));
  return uploaded;
}
