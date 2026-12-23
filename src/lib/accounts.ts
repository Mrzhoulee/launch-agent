import { signOffName } from "./sender";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "./db";
import { authAttempts, invites, memberships, sessions, users, workspaces, type User, type Workspace } from "./db/schema";
import { decoyHash, hashPassword, PASSWORD_MIN, verifyPassword } from "./auth/password";
import { isEmail } from "./integrations/google";
import { newId } from "./ids";
import { claimEarlyOffer } from "./early-offer";
import { createWorkspace, logActivity } from "./store";
import { isTimezone } from "./time";

export const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;
const MAX_FAILED = 10;
const LOCK_MINUTES = 15;

export type SignUpInput = { name: string; email: string; company: string; password: string; timezone: string; inviteToken?: string };

export class AccountError extends Error {}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Creates an account. With an invite it joins that workspace, otherwise it starts a new one. */
export async function signUp(db: Db, input: SignUpInput): Promise<{ user: User; workspace: Workspace }> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim().slice(0, 80);
  const company = input.company.trim().slice(0, 80);
  const invite = input.inviteToken ? await readInvite(db, input.inviteToken) : null;
  if (input.inviteToken && !invite) throw new AccountError("That invite link has expired or was already used. Ask for a new one.");

  if (!name) throw new AccountError("Add your name.");
  if (!invite && !company) throw new AccountError("Add your company name.");
  if (!isEmail(email)) throw new AccountError("Use a valid work email.");
  if (input.password.length < PASSWORD_MIN) throw new AccountError(`Use a password with at least ${PASSWORD_MIN} characters.`);
  if (input.password.length > 200) throw new AccountError("That password is too long.");

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) throw new AccountError("An account with this email already exists. Sign in instead.");

  const user: User = { id: newId("usr"), email, name, passwordHash: await hashPassword(input.password), createdAt: new Date() };
  await db.insert(users).values(user);

  if (invite) {
    await acceptInvite(db, input.inviteToken!, user);
    return { user, workspace: invite.workspace };
  }
  // Drafts are signed with the first name given here, so they never go out as [Your name].
  const workspace = await createWorkspace(db, { name: company, timezone: isTimezone(input.timezone) ? input.timezone : "UTC", senderName: signOffName(name) });
  await db.insert(memberships).values({ id: newId("mem"), userId: user.id, workspaceId: workspace.id, role: "owner", createdAt: new Date() });
  // The account matters more than the offer, so a problem here never stops someone signing up.
  await claimEarlyOffer(db, workspace.id).catch((err) => console.error("Early offer failed", err));
  return { user, workspace };
}

/**
 * Sign in with Google, for an email Google has verified. Signs in the account with that email,
 * or creates one named after the email, with a random password the person never needs.
 */
export async function signInWithGoogle(
  db: Db,
  input: { email: string; timezone: string; inviteToken?: string },
): Promise<{ user: User; workspace: Workspace; created: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!isEmail(email)) throw new AccountError("Google did not share a valid email.");
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (user) {
    const workspace = input.inviteToken ? await acceptInvite(db, input.inviteToken, user) : await defaultWorkspaceFor(db, user.id);
    if (!workspace) throw new AccountError("This account has no workspace yet.");
    return { user, workspace, created: false };
  }
  const name = nameFromEmail(email);
  const created = await signUp(db, {
    name,
    email,
    company: name,
    password: randomBytes(32).toString("base64url"),
    timezone: input.timezone,
    inviteToken: input.inviteToken,
  });
  return { ...created, created: true };
}

/** "otto.tan@x.com" becomes "Otto Tan". People can change it later. */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const words = local.split(/[._+-]+/).filter(Boolean);
  const name = words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");
  return (name || "New user").slice(0, 80);
}

/** Checks an email and password. Locks the email for a while after repeated failures. */
export async function authenticate(db: Db, rawEmail: string, password: string, now = new Date()): Promise<User> {
  const email = rawEmail.trim().toLowerCase();
  const key = `email:${email}`;

  const [attempt] = await db.select().from(authAttempts).where(eq(authAttempts.key, key)).limit(1);
  if (attempt && attempt.resetAt > now && attempt.count >= MAX_FAILED) {
    throw new AccountError(`Too many attempts. Try again in ${LOCK_MINUTES} minutes.`);
  }

  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const ok = await verifyPassword(password, user?.passwordHash ?? (await decoyHash()));
  if (!user || !ok) {
    const resetAt = new Date(now.getTime() + LOCK_MINUTES * 60_000);
    if (attempt && attempt.resetAt > now) {
      await db.update(authAttempts).set({ count: attempt.count + 1 }).where(eq(authAttempts.key, key));
    } else if (attempt) {
      await db.update(authAttempts).set({ count: 1, resetAt }).where(eq(authAttempts.key, key));
    } else {
      await db.insert(authAttempts).values({ key, count: 1, resetAt });
    }
    throw new AccountError("That email and password do not match.");
  }
  if (attempt) await db.delete(authAttempts).where(eq(authAttempts.key, key));
  return user;
}

export async function changePassword(db: Db, user: User, current: string, next: string): Promise<void> {
  if (!(await verifyPassword(current, user.passwordHash))) throw new AccountError("Your current password is not right.");
  if (next.length < PASSWORD_MIN) throw new AccountError(`Use a password with at least ${PASSWORD_MIN} characters.`);
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, user.id));
  // Sign out every other session.
  await db.delete(sessions).where(eq(sessions.userId, user.id));
}

// Workspaces and members

export async function workspacesFor(db: Db, userId: string): Promise<Array<{ workspace: Workspace; role: "owner" | "member" }>> {
  return db
    .select({ workspace: workspaces, role: memberships.role })
    .from(memberships)
    .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(memberships.createdAt));
}

export async function defaultWorkspaceFor(db: Db, userId: string): Promise<Workspace | undefined> {
  return (await workspacesFor(db, userId))[0]?.workspace;
}

export async function roleIn(db: Db, userId: string, workspaceId: string): Promise<"owner" | "member" | null> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.workspaceId, workspaceId)))
    .limit(1);
  return row?.role ?? null;
}

export async function listMembers(db: Db, workspaceId: string) {
  return db
    .select({ id: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(asc(memberships.createdAt));
}

export async function removeMember(db: Db, workspaceId: string, actor: User, memberId: string): Promise<void> {
  if ((await roleIn(db, actor.id, workspaceId)) !== "owner") throw new AccountError("Only owners can remove people.");
  const members = await listMembers(db, workspaceId);
  const target = members.find((m) => m.id === memberId);
  if (!target) throw new AccountError("That person is not in this workspace.");
  if (target.role === "owner" && members.filter((m) => m.role === "owner").length === 1) {
    throw new AccountError("A workspace needs at least one owner.");
  }
  await db.delete(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, memberId)));
  await db.delete(sessions).where(and(eq(sessions.workspaceId, workspaceId), eq(sessions.userId, memberId)));
  await logActivity(db, { workspaceId, userId: actor.id, message: `${actor.name} removed ${target.name} from the workspace.` });
}

// Invites. The link holds a random token; the database stores only its hash.

export async function createInvite(db: Db, workspaceId: string, actor: User, role: "owner" | "member" = "member"): Promise<string> {
  if ((await roleIn(db, actor.id, workspaceId)) !== "owner") throw new AccountError("Only owners can invite people.");
  const token = randomBytes(24).toString("base64url");
  await db.insert(invites).values({
    id: hashToken(token),
    workspaceId,
    createdBy: actor.id,
    role,
    expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    usedAt: null,
    usedBy: null,
    createdAt: new Date(),
  });
  return token;
}

export async function readInvite(db: Db, token: string, now = new Date()) {
  const [row] = await db
    .select({ invite: invites, workspace: workspaces })
    .from(invites)
    .innerJoin(workspaces, eq(invites.workspaceId, workspaces.id))
    .where(and(eq(invites.id, hashToken(token)), isNull(invites.usedAt), gt(invites.expiresAt, now)))
    .limit(1);
  return row ?? null;
}

export async function acceptInvite(db: Db, token: string, user: User): Promise<Workspace> {
  const found = await readInvite(db, token);
  if (!found) throw new AccountError("That invite link has expired or was already used.");
  const claimed = await db
    .update(invites)
    .set({ usedAt: new Date(), usedBy: user.id })
    .where(and(eq(invites.id, found.invite.id), isNull(invites.usedAt)))
    .returning({ id: invites.id });
  if (!claimed.length) throw new AccountError("That invite link was just used.");
  if (!(await roleIn(db, user.id, found.workspace.id))) {
    await db.insert(memberships).values({ id: newId("mem"), userId: user.id, workspaceId: found.workspace.id, role: found.invite.role, createdAt: new Date() });
  }
  await logActivity(db, { workspaceId: found.workspace.id, userId: user.id, message: `${user.name} joined the workspace.` });
  return found.workspace;
}

export async function listOpenInvites(db: Db, workspaceId: string) {
  return db
    .select({ id: invites.id, role: invites.role, expiresAt: invites.expiresAt, createdAt: invites.createdAt })
    .from(invites)
    .where(and(eq(invites.workspaceId, workspaceId), isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
    .orderBy(asc(invites.createdAt));
}

export async function revokeInvite(db: Db, workspaceId: string, actor: User, inviteId: string): Promise<void> {
  if ((await roleIn(db, actor.id, workspaceId)) !== "owner") throw new AccountError("Only owners can revoke invites.");
  await db.delete(invites).where(and(eq(invites.id, inviteId), eq(invites.workspaceId, workspaceId)));
}

// Sessions. The browser holds a random token; the database stores only its hash.

export async function startSession(db: Db, userId: string, workspaceId: string, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ id: hashToken(token), userId, workspaceId, expiresAt, createdAt: now });
  return { token, expiresAt };
}

export async function readSession(db: Db, token: string, now = new Date()) {
  const [row] = await db
    .select({ user: users, workspace: workspaces, role: memberships.role })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .innerJoin(workspaces, eq(sessions.workspaceId, workspaces.id))
    .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.workspaceId, workspaces.id)))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, now)))
    .limit(1);
  return row;
}

export async function switchSessionWorkspace(db: Db, token: string, userId: string, workspaceId: string): Promise<void> {
  if (!(await roleIn(db, userId, workspaceId))) throw new AccountError("You are not a member of that workspace.");
  await db.update(sessions).set({ workspaceId }).where(and(eq(sessions.id, hashToken(token)), eq(sessions.userId, userId)));
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}
