import { and, asc, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { ClaudeUnavailableError } from "./agent/claude";
import { launchReport, type LaunchReport } from "./agent/report";
import { LimitError } from "./billing/usage";
import type { Db } from "./db";
import { actions, inboxMessages, watchedThreads, type Action, type InboxMessage, type Launch, type WatchedThread, type Workspace } from "./db/schema";
import { hnItemId, hnThread } from "./hn";
import { isEnabled } from "./integrations/catalog";
import { newId } from "./ids";
import { addWatchedComment, draftReply } from "./inbox";
import { addDays, localDate, zonedToInstant } from "./time";
import type { WatchPlatform } from "./types";

/**
 * Launch day war room: one screen with what went out, what is next, and every
 * conversation that needs an answer. Hacker News threads are read through the public
 * HN search API and their comments land in the inbox, where Claude drafts replies.
 * Product Hunt, Reddit and X do not let Ignita read comments, so those stay as links.
 */

export class WatchError extends Error {}

const MAX_WATCHES = 10;
/** How long a thread's comments are trusted before checking again. */
const FRESH_MS = 2 * 60_000;
/** Replies Claude drafts per refresh, so one busy thread cannot use every action at once. */
const DRAFTS_PER_REFRESH = 5;

export const PLATFORM_NAME: Record<WatchPlatform, string> = {
  hacker_news: "Hacker News",
  product_hunt: "Product Hunt",
  reddit: "Reddit",
  x: "X",
  other: "Link",
};

export function platformOf(link: string): WatchPlatform {
  const host = new URL(link).hostname.replace(/^(www|old|mobile)\./, "");
  if (host === "news.ycombinator.com") return "hacker_news";
  if (host === "producthunt.com") return "product_hunt";
  if (host === "reddit.com" || host === "redd.it") return "reddit";
  if (host === "x.com" || host === "twitter.com") return "x";
  return "other";
}

/** Platforms whose comments Ignita reads on its own. */
export function readable(platform: WatchPlatform): boolean {
  return platform === "hacker_news";
}

export async function listWatches(db: Db, launchId: string): Promise<WatchedThread[]> {
  return db.select().from(watchedThreads).where(eq(watchedThreads.launchId, launchId)).orderBy(asc(watchedThreads.createdAt));
}

export async function watchThread(db: Db, workspace: Workspace, launch: Launch, link: string, selfHandle = ""): Promise<WatchedThread> {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new WatchError("Paste the full link, starting with https://");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new WatchError("Paste a web link, starting with https://");
  const existing = await listWatches(db, launch.id);
  if (existing.some((w) => w.url === url.toString())) throw new WatchError("You are already watching that link.");
  if (existing.length >= MAX_WATCHES) throw new WatchError(`The war room watches up to ${MAX_WATCHES} links per launch. Remove one first.`);
  const platform = platformOf(url.toString());
  const externalId = platform === "hacker_news" ? hnItemId(url.toString()) : null;
  if (platform === "hacker_news" && !externalId) throw new WatchError("Use the Hacker News thread link, the one with item?id= in it.");
  const row: WatchedThread = {
    id: newId("wch"),
    workspaceId: workspace.id,
    launchId: launch.id,
    platform,
    url: url.toString(),
    externalId,
    selfHandle: selfHandle.trim().replace(/^@/, "").slice(0, 60),
    lastCheckedAt: null,
    lastError: null,
    createdAt: new Date(),
  };
  await db.insert(watchedThreads).values(row);
  return row;
}

export async function unwatchThread(db: Db, launch: Launch, id: string): Promise<void> {
  await db.delete(watchedThreads).where(and(eq(watchedThreads.id, id), eq(watchedThreads.launchId, launch.id)));
}

/**
 * Checks watched Hacker News threads for new comments, adds them to the inbox and has
 * Claude draft replies to a few of them. Returns how many comments were added.
 */
export async function refreshWatches(db: Db, workspace: Workspace, launch: Launch, opts: { force?: boolean; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const due = (await listWatches(db, launch.id)).filter(
    (w) => readable(w.platform) && w.externalId && (opts.force || !w.lastCheckedAt || now.getTime() - w.lastCheckedAt.getTime() > FRESH_MS),
  );
  const added: InboxMessage[] = [];
  for (const w of due) {
    try {
      const thread = await hnThread(w.externalId!);
      const self = w.selfHandle.toLowerCase();
      for (const c of thread.comments.slice(0, 200)) {
        if (self && c.author.toLowerCase() === self) continue;
        const saved = await addWatchedComment(db, workspace.id, {
          launchId: launch.id,
          externalId: `hn:${c.id}`,
          platform: PLATFORM_NAME.hacker_news,
          url: c.url,
          from: c.author,
          text: c.text,
          at: c.createdAt,
        });
        if (saved) added.push(saved);
      }
      await db.update(watchedThreads).set({ lastCheckedAt: now, lastError: null }).where(eq(watchedThreads.id, w.id));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await db.update(watchedThreads).set({ lastCheckedAt: now, lastError: message.slice(0, 300) }).where(eq(watchedThreads.id, w.id));
    }
  }

  // Newest first, a few per refresh. The hourly inbox check drafts the rest.
  const toDraft = added.sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime()).slice(0, DRAFTS_PER_REFRESH);
  for (const msg of toDraft) {
    try {
      await draftReply(db, workspace, msg);
    } catch (err) {
      if (err instanceof LimitError || err instanceof ClaudeUnavailableError) break;
      console.error("War room draft failed", err);
    }
  }
  return added.length;
}

export type WarRoom = {
  /** Days from launch day: negative before, 0 on the day. */
  day: number;
  today: string;
  report: LaunchReport;
  sentToday: number;
  waiting: number;
  upNext: Action[];
  conversations: InboxMessage[];
  watches: WatchedThread[];
};

export async function warRoom(db: Db, workspace: Workspace, launch: Launch, now = new Date()): Promise<WarRoom> {
  const today = localDate(now, workspace.timezone);
  const dayStart = zonedToInstant(today, "00:00", workspace.timezone);
  const since = zonedToInstant(addDays(launch.launchDate, -2), "00:00", workspace.timezone);
  const [report, sentRows, waitingRows, upNext, conversations, watches] = await Promise.all([
    launchReport(db, launch),
    db
      .select({ n: sql<number>`count(*)` })
      .from(actions)
      .where(and(eq(actions.launchId, launch.id), eq(actions.status, "executed"), gte(actions.executedAt, dayStart))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(actions)
      .where(and(eq(actions.launchId, launch.id), eq(actions.status, "pending"))),
    db
      .select()
      .from(actions)
      .where(and(eq(actions.launchId, launch.id), inArray(actions.status, ["approved", "pending"]), gte(actions.scheduledFor, now)))
      .orderBy(asc(actions.scheduledFor))
      .limit(8),
    db
      .select()
      .from(inboxMessages)
      .where(
        and(
          eq(inboxMessages.workspaceId, workspace.id),
          inArray(inboxMessages.status, ["new", "drafted", "needs_you"]),
          or(eq(inboxMessages.launchId, launch.id), gte(inboxMessages.receivedAt, since)),
        ),
      )
      .orderBy(desc(inboxMessages.receivedAt))
      .limit(30),
    listWatches(db, launch.id),
  ]);
  const day = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${launch.launchDate}T00:00:00Z`)) / 86_400_000);
  return {
    day,
    today,
    report,
    sentToday: Number(sentRows[0]?.n ?? 0),
    waiting: Number(waitingRows[0]?.n ?? 0),
    // Tools switched off for now never go out, so they are not shown as coming up.
    upNext: upNext.filter((a) => isEnabled(a.integrationId)),
    conversations,
    watches,
  };
}
