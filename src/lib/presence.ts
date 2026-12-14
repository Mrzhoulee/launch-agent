import { and, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db";
import { activity, launches, presence, users, workspaces } from "./db/schema";

/** Ignita's founder. The Online now page opens for this account and for anyone in ADMIN_EMAILS. */
export const OWNER_EMAIL = "zhoulee1956@gmail.com";

/** Tabs check in every minute. A background tab can run a minute late, so allow a little more. */
export const ONLINE_WINDOW_MS = 150_000;

const tabId = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);

const checkInSchema = z.object({
  tabId,
  path: z.string().startsWith("/").max(300),
  title: z.string().max(200).default(""),
  visible: z.boolean(),
});

const goneSchema = z.object({ tabId, gone: z.literal(true) });

export type CheckIn = z.infer<typeof checkInSchema>;
export type Goodbye = z.infer<typeof goneSchema>;

/** Reads what a tab sent: a check in, a goodbye when it closes, or null for anything else. */
export function parseCheckIn(body: unknown): CheckIn | Goodbye | null {
  const gone = goneSchema.safeParse(body);
  if (gone.success) return gone.data;
  const checkIn = checkInSchema.safeParse(body);
  return checkIn.success ? checkIn.data : null;
}

function rowId(userId: string, tab: string): string {
  return `${userId}:${tab}`;
}

export async function recordCheckIn(db: Db, userId: string, workspaceId: string, input: CheckIn, now = new Date()): Promise<void> {
  const fields = { workspaceId, path: input.path, title: input.title, visible: input.visible, seenAt: now };
  await db
    .insert(presence)
    .values({ id: rowId(userId, input.tabId), userId, ...fields })
    .onConflictDoUpdate({ target: presence.id, set: fields });
}

/** A tab was closed. */
export async function removeTab(db: Db, userId: string, tab: string): Promise<void> {
  await db.delete(presence).where(eq(presence.id, rowId(userId, tab)));
}

/** Forgets tabs that stopped checking in, like a laptop that went to sleep. */
export async function pruneClosedTabs(db: Db, now = new Date()): Promise<void> {
  await db.delete(presence).where(lt(presence.seenAt, new Date(now.getTime() - ONLINE_WINDOW_MS)));
}

/** "Prep kit | Ignita" becomes "Prep kit". Falls back to the path when a page has no title. */
export function pageLabel(title: string, path: string): string {
  const label = title.replace(/\s*\|\s*Ignita\s*$/, "").trim();
  return label || path;
}

function launchIdIn(path: string): string | null {
  const id = /^\/app\/launches\/([^/?#]+)/.exec(path)?.[1];
  return id && id !== "new" ? id : null;
}

export type OpenTab = { id: string; page: string; launch: string | null; visible: boolean; seenAt: Date };
export type OnlinePerson = {
  userId: string;
  name: string;
  email: string;
  workspaceId: string;
  workspace: string;
  tabs: OpenTab[];
  lastAction: { message: string; at: Date } | null;
};

/** Everyone with Ignita open right now, people looking at it first, then the most recent. */
export async function onlineNow(db: Db, now = new Date()): Promise<OnlinePerson[]> {
  const rows = await db
    .select({ tab: presence, name: users.name, email: users.email, workspace: workspaces.name })
    .from(presence)
    .innerJoin(users, eq(presence.userId, users.id))
    .innerJoin(workspaces, eq(presence.workspaceId, workspaces.id))
    .where(gt(presence.seenAt, new Date(now.getTime() - ONLINE_WINDOW_MS)))
    .orderBy(desc(presence.seenAt));
  if (rows.length === 0) return [];

  const launchIds = [...new Set(rows.map((r) => launchIdIn(r.tab.path)).filter((id): id is string => id !== null))];
  const launchNames = new Map(
    launchIds.length > 0
      ? (await db.select({ id: launches.id, name: launches.name }).from(launches).where(inArray(launches.id, launchIds))).map((l) => [l.id, l.name])
      : [],
  );

  const people = new Map<string, OnlinePerson>();
  for (const r of rows) {
    const person = people.get(r.tab.userId) ?? {
      userId: r.tab.userId,
      name: r.name,
      email: r.email,
      workspaceId: r.tab.workspaceId,
      workspace: r.workspace,
      tabs: [],
      lastAction: null,
    };
    const launchId = launchIdIn(r.tab.path);
    person.tabs.push({
      id: r.tab.id,
      page: pageLabel(r.tab.title, r.tab.path),
      launch: launchId ? (launchNames.get(launchId) ?? null) : null,
      visible: r.tab.visible,
      seenAt: r.tab.seenAt,
    });
    people.set(r.tab.userId, person);
  }

  await Promise.all(
    [...people.values()].map(async (person) => {
      const [last] = await db
        .select({ message: activity.message, at: activity.createdAt })
        .from(activity)
        // Searching inside the workspace uses the activity index, so this stays quick as the log grows.
        .where(and(eq(activity.workspaceId, person.workspaceId), eq(activity.userId, person.userId)))
        .orderBy(desc(activity.createdAt))
        .limit(1);
      person.lastAction = last ?? null;
    }),
  );

  const looking = (p: OnlinePerson) => (p.tabs.some((t) => t.visible) ? 1 : 0);
  // Tabs are newest first, so the first one is the latest check in.
  const latest = (p: OnlinePerson) => p.tabs[0]?.seenAt.getTime() ?? 0;
  return [...people.values()].sort((a, b) => looking(b) - looking(a) || latest(b) - latest(a));
}
