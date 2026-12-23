import { and, asc, eq } from "drizzle-orm";
import { decryptJson, encryptJson } from "../crypto";
import type { Db } from "../db";
import { memberships, slackPeople, users, workspaces, type User } from "../db/schema";

/** Who a Slack person is in Ignita. Only people on the team can approve, and that is checked on every tap. */

const LINK_MINUTES = 60;
/** Marks what a sealed link is for, since tool keys are sealed the same way. */
const PURPOSE = "link-slack";

export type SlackPerson = { workspaceId: string; slackId: string; slackName: string };

export async function linkPerson(db: Db, who: { workspaceId: string; slackId: string; userId: string }): Promise<void> {
  await db
    .insert(slackPeople)
    .values({ ...who, createdAt: new Date() })
    .onConflictDoUpdate({ target: [slackPeople.workspaceId, slackPeople.slackId], set: { userId: who.userId } });
}

/** The teammate behind a Slack person, or null when they are not linked or no longer on the team. */
export async function personFor(db: Db, workspaceId: string, slackId: string): Promise<User | null> {
  const [row] = await db
    .select({ user: users })
    .from(slackPeople)
    .innerJoin(users, eq(slackPeople.userId, users.id))
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.workspaceId, slackPeople.workspaceId)))
    .where(and(eq(slackPeople.workspaceId, workspaceId), eq(slackPeople.slackId, slackId)))
    .limit(1);
  return row?.user ?? null;
}

/** Seals who a private link is for, so it cannot be changed or made up. */
export function linkToken(who: SlackPerson, now = new Date()): string {
  return encryptJson({ ...who, purpose: PURPOSE, until: now.getTime() + LINK_MINUTES * 60_000 });
}

export function readLinkToken(token: string, now = new Date()): SlackPerson | null {
  try {
    const { purpose, until, workspaceId, slackId, slackName } = decryptJson<SlackPerson & { purpose?: string; until?: number }>(token);
    if (purpose !== PURPOSE || !until || until < now.getTime()) return null;
    return { workspaceId, slackId, slackName };
  } catch {
    return null;
  }
}

/** The team a private link is for, whether this person is on it, and who can invite them. Null when the team is gone. */
export async function teamForLink(db: Db, workspaceId: string, userId: string): Promise<{ name: string; onTeam: boolean; owner: string | null } | null> {
  const [workspace] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!workspace) return null;
  const team = await db
    .select({ id: users.id, name: users.name, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(asc(memberships.createdAt));
  return { name: workspace.name, onTeam: team.some((m) => m.id === userId), owner: team.find((m) => m.role === "owner")?.name ?? null };
}

export function notOnTeam(team: { name: string; owner: string | null }): string {
  return `You are not on the ${team.name} team in Ignita yet. Ask ${team.owner ?? "the owner"} for an invite, then press the button in Slack again.`;
}

export const LINK_EXPIRED = "This link has expired. Press the button in Slack again for a new one.";
export const SIGN_IN_FIRST = "Sign in to Ignita first, then press the button in Slack again.";
