import { and, asc, count, desc, eq, gte, inArray, isNull, max, min, or, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { monthKey, planOf } from "./billing/usage";
import type { Db } from "./db";
import { claudeCalls, launches, memberships, pageVisits, sessions, usage, users, workspaces } from "./db/schema";
import { entryStart, OWNER_EMAIL, type HistoryEntry, type PersonHistory } from "./presence";
import { localDate, zonedToInstant } from "./time";
import { CLAUDE_FEATURES, type ClaudeFeature } from "./types";

/** The numbers behind /app/admin: who uses Ignita, how much, and what it costs. */

/** The founder's own account and Ignita's mailbox. */
const OWNERS = new Set([OWNER_EMAIL, "admin@ignita.dev"]);

/** Only the founder's two accounts. These pages show every customer, so ADMIN_EMAILS is not enough. */
export function isOwner(email: string): boolean {
  return OWNERS.has(email.toLowerCase());
}

/** Claude actions and what they cost. unpriced counts actions the cost leaves out, because their model has no known price. */
export type Spend = { actions: number; costMicros: number; unpriced: number };
export type FeatureSpend = Spend & { feature: ClaudeFeature; label: string };

export type AdminPerson = { id: string; name: string; email: string; role: "owner" | "member"; signedUpAt: Date; lastSeenAt: Date; spend: Spend };

export type AdminCompany = {
  id: string;
  name: string;
  plan: string;
  /** Claude actions this month, and how many are left with any bonus ones. */
  used: number;
  left: number;
  launches: number;
  /** Everything saved for the company this month. */
  spend: Spend;
  /** The part Ignita did on its own, like the scheduled runs. */
  alone: Spend;
  people: AdminPerson[];
  lastSeenAt: Date | null;
};

const spendColumns = {
  actions: count(),
  costMicros: sql<number>`coalesce(sum(${claudeCalls.costMicros}), 0)`.mapWith(Number),
  unpriced: sql<number>`count(*) - count(${claudeCalls.costMicros})`.mapWith(Number),
};

function add(rows: Spend[]): Spend {
  const sum = { actions: 0, costMicros: 0, unpriced: 0 };
  for (const r of rows) {
    sum.actions += r.actions;
    sum.costMicros += r.costMicros;
    sum.unpriced += r.unpriced;
  }
  return sum;
}

/** What the credits went on, most expensive first. */
function byFeature(rows: Array<Spend & { feature: ClaudeFeature }>): FeatureSpend[] {
  return [...new Set(rows.map((r) => r.feature))]
    .map((feature) => ({ feature, label: CLAUDE_FEATURES[feature], ...add(rows.filter((r) => r.feature === feature)) }))
    .sort((a, b) => b.costMicros - a.costMicros || b.actions - a.actions);
}

/** The 1st of the month in UTC, when Claude actions reset. */
function monthStart(now: Date): Date {
  return new Date(`${monthKey(now)}-01T00:00:00Z`);
}

/** The last time each person had a page open or signed in. */
async function lastSeen(db: Db): Promise<Map<string, Date>> {
  const [visits, signIns] = await Promise.all([
    db.select({ userId: pageVisits.userId, at: max(pageVisits.lastSeenAt) }).from(pageVisits).groupBy(pageVisits.userId),
    db.select({ userId: sessions.userId, at: max(sessions.createdAt) }).from(sessions).groupBy(sessions.userId),
  ]);
  const seen = new Map<string, Date>();
  for (const { userId, at } of [...visits, ...signIns]) {
    const known = seen.get(userId);
    if (at && (!known || at > known)) seen.set(userId, at);
  }
  return seen;
}

/** When costs were first saved, or null when Claude has not been used since. */
async function costsStart(db: Db): Promise<Date | null> {
  const [first] = await db.select({ at: min(claudeCalls.createdAt) }).from(claudeCalls);
  return first?.at ?? null;
}

/** Companies with this month's numbers, most Claude actions first. With ids, only those. */
async function loadCompanies(db: Db, now: Date, ids?: string[]) {
  const only = (column: SQLiteColumn) => (ids ? inArray(column, ids) : undefined);
  const [spaces, members, used, calls, running, seen] = await Promise.all([
    db.select().from(workspaces).where(only(workspaces.id)),
    db
      .select({ workspaceId: memberships.workspaceId, role: memberships.role, id: users.id, name: users.name, email: users.email, signedUpAt: users.createdAt })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(only(memberships.workspaceId))
      .orderBy(asc(memberships.createdAt)),
    db
      .select({ workspaceId: usage.workspaceId, fromPlan: usage.claudeActions, fromBonus: usage.bonusUsed })
      .from(usage)
      .where(and(eq(usage.month, monthKey(now)), only(usage.workspaceId))),
    db
      .select({ workspaceId: claudeCalls.workspaceId, userId: claudeCalls.userId, feature: claudeCalls.feature, ...spendColumns })
      .from(claudeCalls)
      .where(and(gte(claudeCalls.createdAt, monthStart(now)), only(claudeCalls.workspaceId)))
      .groupBy(claudeCalls.workspaceId, claudeCalls.userId, claudeCalls.feature),
    db
      .select({ workspaceId: launches.workspaceId, n: count() })
      .from(launches)
      .where(and(inArray(launches.status, ["active", "paused"]), only(launches.workspaceId)))
      .groupBy(launches.workspaceId),
    lastSeen(db),
  ]);

  const companies = spaces.map((ws): AdminCompany => {
    const mine = calls.filter((c) => c.workspaceId === ws.id);
    const month = used.find((u) => u.workspaceId === ws.id);
    const plan = planOf(ws);
    const people = members
      .filter((m) => m.workspaceId === ws.id)
      .map(({ workspaceId: _, ...m }) => ({ ...m, lastSeenAt: seen.get(m.id) ?? m.signedUpAt, spend: add(mine.filter((c) => c.userId === m.id)) }));
    return {
      id: ws.id,
      name: ws.name,
      plan: plan.name,
      used: (month?.fromPlan ?? 0) + (month?.fromBonus ?? 0),
      left: Math.max(0, plan.claudeActions - (month?.fromPlan ?? 0)) + ws.bonusActions,
      launches: running.find((r) => r.workspaceId === ws.id)?.n ?? 0,
      spend: add(mine),
      alone: add(mine.filter((c) => c.userId === null)),
      people,
      lastSeenAt: people.length ? new Date(Math.max(...people.map((p) => p.lastSeenAt.getTime()))) : null,
    };
  });
  companies.sort((a, b) => b.used - a.used || (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0));
  return { companies, calls };
}

export async function adminOverview(db: Db, now: Date, tz: string) {
  const midnight = zonedToInstant(localDate(now, tz), "00:00", tz);
  const [{ companies, calls }, signUps, [today], costsFrom] = await Promise.all([
    loadCompanies(db, now),
    db.select({ at: users.createdAt }).from(users),
    db.select(spendColumns).from(claudeCalls).where(gte(claudeCalls.createdAt, midnight)),
    costsStart(db),
  ]);
  return {
    people: signUps.length,
    newPeople: signUps.filter((u) => u.at >= monthStart(now)).length,
    /** Claude actions this month, counted since the 1st. */
    actions: companies.reduce((n, c) => n + c.used, 0),
    /** Credits, counted since costs were first saved. */
    month: add(calls),
    today: add(today ? [today] : []),
    costsFrom,
    features: byFeature(calls),
    companies,
  };
}

/**
 * Everything about one person, or null when there is no such person. When they are the only one in a company,
 * all of its Claude work counts as theirs, including the runs Ignita did for them on a schedule.
 */
export async function adminPerson(db: Db, userId: string, now: Date) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return null;
  const ids = (await db.select({ id: memberships.workspaceId }).from(memberships).where(eq(memberships.userId, userId))).map((m) => m.id);
  const { companies, calls } = await loadCompanies(db, now, ids);
  const alone = companies.filter((c) => c.people.length === 1).map((c) => c.id);
  const [ever, months, seen, costsFrom, theirLaunches] = await Promise.all([
    db
      .select({ workspaceId: claudeCalls.workspaceId, ...spendColumns })
      .from(claudeCalls)
      .where(or(eq(claudeCalls.userId, userId), and(isNull(claudeCalls.userId), inArray(claudeCalls.workspaceId, alone))))
      .groupBy(claudeCalls.workspaceId),
    db
      .select({ month: usage.month, n: sql<number>`${usage.claudeActions} + ${usage.bonusUsed}`.mapWith(Number) })
      .from(usage)
      .where(inArray(usage.workspaceId, alone)),
    lastSeen(db),
    costsStart(db),
    db
      .select({ id: launches.id, workspaceId: launches.workspaceId, name: launches.name, status: launches.status })
      .from(launches)
      .where(inArray(launches.workspaceId, ids))
      .orderBy(desc(launches.createdAt), asc(launches.name)),
  ]);
  const isAlone = (c: { workspaceId: string }) => alone.includes(c.workspaceId);
  const theirs = calls.filter((c) => c.userId === userId || (c.userId === null && isAlone(c)));
  const total = (rows: Array<{ n: number }>) => rows.reduce((n, r) => n + r.n, 0);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    signedUpAt: user.createdAt,
    lastSeenAt: seen.get(user.id) ?? user.createdAt,
    companies,
    launches: theirLaunches,
    /** Claude actions. With teammates, only the ones saved with their name on them count. */
    used: {
      month: total(months.filter((m) => m.month === monthKey(now))) + add(theirs.filter((c) => !isAlone(c))).actions,
      ever: total(months) + add(ever.filter((c) => !isAlone(c))).actions,
    },
    month: add(theirs),
    ever: add(ever),
    features: byFeature(theirs),
    costsFrom,
  };
}

export type FeedItem = { userId: string; name: string; workspace: string; entry: HistoryEntry };

/** Everyone's history in one list, newest first. */
export function feed(people: PersonHistory[], limit: number): FeedItem[] {
  return people
    .flatMap((p) => p.entries.map((entry) => ({ userId: p.userId, name: p.name, workspace: p.workspace, entry })))
    .sort((a, b) => entryStart(b.entry) - entryStart(a.entry))
    .slice(0, limit);
}

/** Splits a list that is newest first into days, in the reader's timezone. */
export function byDay<T extends { entry: HistoryEntry }>(items: T[], tz: string): Array<{ date: string; items: T[] }> {
  const days: Array<{ date: string; items: T[] }> = [];
  for (const item of items) {
    const date = localDate(new Date(entryStart(item.entry)), tz);
    const day = days[days.length - 1];
    if (day?.date === date) day.items.push(item);
    else days.push({ date, items: [item] });
  }
  return days;
}
