import type { Db } from "./db";
import { links } from "./db/schema";
import { appUrl } from "./config";
import { shortCode } from "./ids";
import { CATALOG } from "./integrations/catalog";
import type { IntegrationId } from "./types";

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_-]+/g, "-")
      .slice(0, 48) || "launch"
  );
}

/** Adds UTM tags so analytics can tell which tool sent each visit. */
export function withUtm(url: string, channel: IntegrationId, campaign: string): string {
  try {
    const u = new URL(url);
    if (!u.searchParams.has("utm_source")) u.searchParams.set("utm_source", channel);
    if (!u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", slugify(CATALOG[channel].category));
    if (!u.searchParams.has("utm_campaign")) u.searchParams.set("utm_campaign", slugify(campaign));
    return u.toString();
  } catch {
    return url;
  }
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** Creates a tracked short link for one drafted item and returns its public URL. */
export async function createTrackedLink(
  db: Db,
  input: { workspaceId: string; launchId: string; actionId: string; channel: IntegrationId; destination: string; campaign: string },
): Promise<string> {
  const code = shortCode();
  await db.insert(links).values({
    code,
    workspaceId: input.workspaceId,
    launchId: input.launchId,
    actionId: input.actionId,
    channel: input.channel,
    url: withUtm(input.destination, input.channel, input.campaign),
    clicks: 0,
    createdAt: new Date(),
  });
  return `${appUrl()}/r/${code}`;
}
