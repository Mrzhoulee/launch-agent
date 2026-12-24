import { and, desc, eq, gt, gte, inArray, isNotNull, lt, min, ne } from "drizzle-orm";
import { z } from "zod";
import { usd } from "./billing/claude-cost";
import type { Db } from "./db";
import { activity, claudeCalls, claudeMessages, launches, pageVisits, presence, sessions, users, workspaces } from "./db/schema";
import { newId } from "./ids";
import { addDays, formatClock, localDate, zonedToInstant } from "./time";
import { CLAUDE_FEATURES, type ClaudeFeature } from "./types";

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
  const id = rowId(userId, input.tabId);
  const fields = { workspaceId, path: input.path, title: input.title, visible: input.visible, seenAt: now };
  await db.insert(presence).values({ id, userId, ...fields }).onConflictDoUpdate({ target: presence.id, set: fields });
  await extendVisit(db, { tab: id, userId, workspaceId, path: input.path, title: input.title }, now);
}

/** The tab's latest page visit, if it is still going: the tab checked in on it within the online window. */
async function openVisit(db: Db, tab: string, now: Date) {
  const [last] = await db
    .select({ id: pageVisits.id, path: pageVisits.path, lastSeenAt: pageVisits.lastSeenAt })
    .from(pageVisits)
    .where(eq(pageVisits.tab, tab))
    .orderBy(desc(pageVisits.lastSeenAt))
    .limit(1);
  return last && now.getTime() - last.lastSeenAt.getTime() <= ONLINE_WINDOW_MS ? last : null;
}

/** Keeps the history: continues the tab's visit on the same page, or starts a new visit when the page changed or the tab went quiet. */
async function extendVisit(
  db: Db,
  visit: { tab: string; userId: string; workspaceId: string; path: string; title: string },
  now: Date,
): Promise<void> {
  const open = await openVisit(db, visit.tab, now);
  if (open && open.path === visit.path) {
    await db
      .update(pageVisits)
      .set(visit.title ? { lastSeenAt: now, title: visit.title } : { lastSeenAt: now })
      .where(eq(pageVisits.id, open.id));
    return;
  }
  await db.insert(pageVisits).values({ id: newId("pv"), ...visit, startedAt: now, lastSeenAt: now });
}

/** A tab was closed. Its last page visit ends now. */
export async function removeTab(db: Db, userId: string, tab: string, now = new Date()): Promise<void> {
  const id = rowId(userId, tab);
  const open = await openVisit(db, id, now);
  if (open) await db.update(pageVisits).set({ lastSeenAt: now }).where(eq(pageVisits.id, open.id));
  await db.delete(presence).where(eq(presence.id, id));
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

/** Launch names for the launch pages among these paths, by launch id. */
async function launchNamesFor(db: Db, paths: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(paths.map(launchIdIn).filter((id): id is string => id !== null))];
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: launches.id, name: launches.name }).from(launches).where(inArray(launches.id, ids));
  return new Map(rows.map((l) => [l.id, l.name]));
}

/** "Prep kit for Acme launch", or just "Inbox". */
function pageWithLaunch(title: string, path: string, launchNames: Map<string, string>): string {
  const page = pageLabel(title, path);
  const launchId = launchIdIn(path);
  const launch = launchId ? launchNames.get(launchId) : undefined;
  return launch ? `${page} for ${launch}` : page;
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

  const launchNames = await launchNamesFor(
    db,
    rows.map((r) => r.tab.path),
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

/** 7:00 this morning in the timezone, or 7:00 yesterday when it is not 7:00 yet. */
export function historyStart(now: Date, tz: string): Date {
  const today = localDate(now, tz);
  const start = zonedToInstant(today, "07:00", tz);
  return start.getTime() <= now.getTime() ? start : zonedToInstant(addDays(today, -1), "07:00", tz);
}

export type HistoryEntry =
  | { kind: "online"; from: Date; to: Date; pages: string[] }
  | { kind: "action"; at: Date; text: string }
  /** Messages in the Claude chat, and the Claude actions they took. The cost is null when a model has no known price. */
  | { kind: "claude"; from: Date; to: Date; count: number; actions: number; costMicros: number | null }
  /** Other work Claude did for them, like finding people. */
  | { kind: "used"; from: Date; to: Date; feature: ClaudeFeature; actions: number; costMicros: number | null }
  | { kind: "signin"; at: Date }
  | { kind: "signup"; at: Date };

export type PersonHistory = { userId: string; name: string; email: string; workspace: string; entries: HistoryEntry[] };

/** When an entry began. Entries are listed by this, newest first, so a stretch online sits below what was done during it. */
export function entryStart(e: HistoryEntry): number {
  return ("from" in e ? e.from : e.at).getTime();
}

function entryEnd(e: HistoryEntry): number {
  return ("to" in e ? e.to : e.at).getTime();
}

/** Claude work of the same kind reads as one line until this much time passes without any. */
const SAME_LINE_MS = 60 * 60_000;

/** Adds an older entry to the line above it when both are the same kind of Claude work. Returns whether it did. */
function joinClaude(newer: HistoryEntry | undefined, older: HistoryEntry): boolean {
  if (!newer || entryStart(newer) - entryEnd(older) > SAME_LINE_MS) return false;
  if (newer.kind === "claude" && older.kind === "claude") newer.count += older.count;
  else if (newer.kind !== "used" || older.kind !== "used" || newer.feature !== older.feature) return false;
  newer.from = older.from;
  newer.actions += older.actions;
  newer.costMicros = newer.costMicros === null || older.costMicros === null ? null : newer.costMicros + older.costMicros;
  return true;
}

/** What an entry was, in plain words. */
export function entryText(e: HistoryEntry): string {
  switch (e.kind) {
    case "online":
      return `Online: ${e.pages.join(", ")}`;
    case "action":
      return e.text;
    case "signin":
      return "Signed in";
    case "signup":
      return "Signed up";
    case "claude":
    case "used": {
      const what = e.kind === "used" ? CLAUDE_FEATURES[e.feature] : e.count === 0 ? "Claude chat" : e.count === 1 ? "Messaged Claude" : `Messaged Claude ${e.count} times`;
      if (e.actions === 0) return what;
      const cost = e.costMicros === null ? "" : `, ${usd(e.costMicros)}`;
      return `${what}: ${e.actions} Claude ${e.actions === 1 ? "action" : "actions"}${cost}`;
    }
  }
}

/** When an entry was: one time, or from and to. */
export function entryTime(e: HistoryEntry, tz: string): string {
  const from = formatClock(new Date(entryStart(e)), tz);
  const to = formatClock(new Date(entryEnd(e)), tz);
  return from === to ? from : `${from} to ${to}`;
}

type Stretch = { from: Date; to: Date; pages: string[] };

/** Joins one person's page visits into stretches of time online. Visits closer than the online window are one stretch. */
export function onlineStretches(visits: Array<{ page: string; startedAt: Date; lastSeenAt: Date }>): Stretch[] {
  const out: Stretch[] = [];
  for (const v of [...visits].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const current = out[out.length - 1];
    if (current && v.startedAt.getTime() <= current.to.getTime() + ONLINE_WINDOW_MS) {
      if (v.lastSeenAt > current.to) current.to = v.lastSeenAt;
      if (!current.pages.includes(v.page)) current.pages.push(v.page);
    } else {
      out.push({ from: v.startedAt, to: v.lastSeenAt, pages: [v.page] });
    }
  }
  return out;
}

/** When page history starts: the oldest saved page visit, or null when there is none yet. */
export async function firstPageVisit(db: Db): Promise<Date | null> {
  const [row] = await db.select({ first: min(pageVisits.lastSeenAt) }).from(pageVisits);
  return row?.first ?? null;
}

/**
 * What each signed up person did since a moment, newest first: time online with the pages they opened,
 * their actions, what Claude did for them, sign ins and sign ups. People with the latest activity come first.
 * With a user id, only that person.
 */
export async function historySince(db: Db, since: Date, onlyUser?: string): Promise<PersonHistory[]> {
  const [visits, actions, chats, calls, signIns, signUps] = await Promise.all([
    db
      .select({
        userId: pageVisits.userId,
        workspaceId: pageVisits.workspaceId,
        path: pageVisits.path,
        title: pageVisits.title,
        startedAt: pageVisits.startedAt,
        lastSeenAt: pageVisits.lastSeenAt,
      })
      .from(pageVisits)
      .where(and(gte(pageVisits.lastSeenAt, since), onlyUser ? eq(pageVisits.userId, onlyUser) : undefined)),
    db
      .select({ userId: activity.userId, workspaceId: activity.workspaceId, message: activity.message, at: activity.createdAt })
      .from(activity)
      .where(and(gte(activity.createdAt, since), onlyUser ? eq(activity.userId, onlyUser) : and(isNotNull(activity.userId), ne(activity.userId, "")))),
    db
      .select({ userId: claudeMessages.userId, workspaceId: claudeMessages.workspaceId, at: claudeMessages.createdAt })
      .from(claudeMessages)
      .where(
        and(
          gte(claudeMessages.createdAt, since),
          eq(claudeMessages.role, "user"),
          onlyUser ? eq(claudeMessages.userId, onlyUser) : isNotNull(claudeMessages.userId),
        ),
      ),
    db
      .select({
        userId: claudeCalls.userId,
        workspaceId: claudeCalls.workspaceId,
        feature: claudeCalls.feature,
        costMicros: claudeCalls.costMicros,
        at: claudeCalls.createdAt,
      })
      .from(claudeCalls)
      .where(and(gte(claudeCalls.createdAt, since), onlyUser ? eq(claudeCalls.userId, onlyUser) : isNotNull(claudeCalls.userId))),
    db
      .select({ userId: sessions.userId, workspaceId: sessions.workspaceId, at: sessions.createdAt })
      .from(sessions)
      .where(and(gte(sessions.createdAt, since), onlyUser ? eq(sessions.userId, onlyUser) : undefined)),
    db
      .select({ userId: users.id, at: users.createdAt })
      .from(users)
      .where(and(gte(users.createdAt, since), onlyUser ? eq(users.id, onlyUser) : undefined)),
  ]);

  const people = new Map<string, { entries: HistoryEntry[]; workspaceId: string | null; workspaceAt: number }>();
  const person = (userId: string) => {
    let p = people.get(userId);
    if (!p) people.set(userId, (p = { entries: [], workspaceId: null, workspaceAt: 0 }));
    return p;
  };
  // Shows each person with the workspace they used last.
  const usedWorkspace = (userId: string, workspaceId: string, at: Date) => {
    const p = person(userId);
    if (at.getTime() >= p.workspaceAt) {
      p.workspaceId = workspaceId;
      p.workspaceAt = at.getTime();
    }
  };

  const launchNames = await launchNamesFor(
    db,
    visits.map((v) => v.path),
  );
  const visitsByUser = new Map<string, Array<{ page: string; startedAt: Date; lastSeenAt: Date }>>();
  for (const v of visits) {
    usedWorkspace(v.userId, v.workspaceId, v.lastSeenAt);
    const list = visitsByUser.get(v.userId) ?? [];
    list.push({ page: pageWithLaunch(v.title, v.path, launchNames), startedAt: v.startedAt, lastSeenAt: v.lastSeenAt });
    visitsByUser.set(v.userId, list);
  }
  for (const [userId, list] of visitsByUser) {
    for (const s of onlineStretches(list)) person(userId).entries.push({ kind: "online", ...s });
  }
  for (const a of actions) {
    if (!a.userId) continue;
    usedWorkspace(a.userId, a.workspaceId, a.at);
    person(a.userId).entries.push({ kind: "action", at: a.at, text: a.message });
  }
  for (const c of chats) {
    if (!c.userId) continue;
    usedWorkspace(c.userId, c.workspaceId, c.at);
    person(c.userId).entries.push({ kind: "claude", from: c.at, to: c.at, count: 1, actions: 0, costMicros: 0 });
  }
  for (const c of calls) {
    if (!c.userId) continue;
    usedWorkspace(c.userId, c.workspaceId, c.at);
    const spent = { from: c.at, to: c.at, actions: 1, costMicros: c.costMicros };
    // A chat's calls join the message before them, so a chat reads as one line with its cost.
    person(c.userId).entries.push(c.feature === "chat" ? { kind: "claude", count: 0, ...spent } : { kind: "used", feature: c.feature, ...spent });
  }
  for (const s of signIns) {
    usedWorkspace(s.userId, s.workspaceId, s.at);
    person(s.userId).entries.push({ kind: "signin", at: s.at });
  }
  for (const u of signUps) person(u.userId).entries.push({ kind: "signup", at: u.at });
  if (people.size === 0) return [];

  const workspaceIds = [...new Set([...people.values()].map((p) => p.workspaceId).filter((id): id is string => id !== null))];
  const [userRows, workspaceRows] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, [...people.keys()])),
    workspaceIds.length > 0
      ? db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).where(inArray(workspaces.id, workspaceIds))
      : Promise.resolve([]),
  ]);
  const usersById = new Map(userRows.map((u) => [u.id, u]));
  const workspaceNames = new Map(workspaceRows.map((w) => [w.id, w.name]));

  const out: PersonHistory[] = [];
  for (const [userId, p] of people) {
    const u = usersById.get(userId);
    if (!u) continue;
    const entries: HistoryEntry[] = [];
    for (const e of p.entries.sort((a, b) => entryStart(b) - entryStart(a) || entryEnd(b) - entryEnd(a))) {
      if (!joinClaude(entries[entries.length - 1], e)) entries.push(e);
    }
    out.push({ userId, name: u.name, email: u.email, workspace: p.workspaceId ? (workspaceNames.get(p.workspaceId) ?? "") : "", entries });
  }
  const latest = (h: PersonHistory) => Math.max(0, ...h.entries.map(entryEnd));
  return out.sort((a, b) => latest(b) - latest(a));
}
