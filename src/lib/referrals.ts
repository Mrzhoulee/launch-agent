import { randomBytes } from "node:crypto";
import { and, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { addCredit, type StripeSubscription } from "./billing/stripe";
import { PLANS, isPlanId } from "./billing/plans";
import { planOf } from "./billing/usage";
import { appUrl } from "./config";
import type { Db } from "./db";
import { referrals, workspaces, type Workspace } from "./db/schema";
import { newId } from "./ids";
import { logActivity } from "./store";

/** A friend who signs up with an invite link gets these right away. */
export const WELCOME_BONUS = 50;
/** The person who invited them gets these when the friend creates a first launch. */
export const LAUNCH_BONUS = 50;
/** Once per workspace, for posting about Ignita on X. */
export const SHARE_BONUS = 5;
/** Most bonus actions one workspace can ever get, so fake signups cannot farm Claude. */
export const BONUS_CAP = 300;
/** Most free months one workspace can earn. */
export const FREE_MONTH_CAP = 12;
/** Cookie that carries an invite code from the invite link to signup. */
export const REF_COOKIE = "ignita_ref";

/** On Free, inviting friends who go on to create a launch unlocks these. Paid plans include them. */
export const UNLOCKS = [
  { feature: "recap", friends: 1, name: "Launch recap page" },
  { feature: "teardown", friends: 3, name: "Competitor teardown" },
  { feature: "war_room", friends: 5, name: "Launch day war room" },
] as const;
export type Feature = (typeof UNLOCKS)[number]["feature"];

const CODE_CHARS = "abcdefghjkmnpqrstuvwxyz23456789";

function randomCode(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 10) || "ignita";
  const bytes = randomBytes(5);
  const tail = Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
  return `${slug}-${tail}`;
}

/** The workspace's invite code. Made the first time it is needed and kept for good. */
export async function referralCodeFor(db: Db, workspace: Pick<Workspace, "id" | "name" | "referralCode">): Promise<string> {
  if (workspace.referralCode) return workspace.referralCode;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode(workspace.name);
    try {
      const [row] = await db
        .update(workspaces)
        .set({ referralCode: code })
        .where(and(eq(workspaces.id, workspace.id), isNull(workspaces.referralCode)))
        .returning({ code: workspaces.referralCode });
      if (row?.code) return row.code;
      // Someone else set it at the same moment. Use theirs.
      const [current] = await db.select({ code: workspaces.referralCode }).from(workspaces).where(eq(workspaces.id, workspace.id)).limit(1);
      if (current?.code) return current.code;
    } catch {
      // Code already taken by another workspace. Try another.
    }
  }
  throw new Error("Could not make an invite code. Try again.");
}

export function inviteLink(code: string): string {
  return `${appUrl()}/invite/${encodeURIComponent(code)}`;
}

export async function findReferrer(db: Db, code: string | undefined | null): Promise<Workspace | null> {
  const clean = (code ?? "").trim().toLowerCase();
  if (!/^[a-z0-9-]{3,40}$/.test(clean)) return null;
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.referralCode, clean)).limit(1);
  return ws ?? null;
}

/** Adds bonus actions, never past the cap. Returns how many were added. */
export async function grantBonus(db: Db, workspaceId: string, units: number): Promise<number> {
  const [before] = await db.select({ earned: workspaces.bonusEarned }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!before) return 0;
  const grant = sql`max(0, min(${units}, ${BONUS_CAP} - ${workspaces.bonusEarned}))`;
  const [after] = await db
    .update(workspaces)
    .set({ bonusActions: sql`${workspaces.bonusActions} + ${grant}`, bonusEarned: sql`${workspaces.bonusEarned} + ${grant}` })
    .where(eq(workspaces.id, workspaceId))
    .returning({ earned: workspaces.bonusEarned });
  return Math.max(0, (after?.earned ?? before.earned) - before.earned);
}

/** Links a new workspace to whoever invited it and gives the welcome bonus. */
export async function recordSignupReferral(db: Db, newWorkspace: Workspace, code: string | undefined | null, now = new Date()): Promise<boolean> {
  const referrer = await findReferrer(db, code);
  if (!referrer || referrer.id === newWorkspace.id) return false;
  const [row] = await db
    .insert(referrals)
    .values({ id: newId("ref"), referrerWorkspaceId: referrer.id, referredWorkspaceId: newWorkspace.id, joinedAt: now })
    .onConflictDoNothing()
    .returning({ id: referrals.id });
  if (!row) return false;
  await db.update(workspaces).set({ referredBy: referrer.id }).where(eq(workspaces.id, newWorkspace.id));
  await grantBonus(db, newWorkspace.id, WELCOME_BONUS);
  await logActivity(db, {
    workspaceId: referrer.id,
    level: "success",
    message: `${newWorkspace.name} joined with your invite link. You get ${LAUNCH_BONUS} Claude actions when they create their first launch.`,
    at: now,
  });
  return true;
}

/** Called after any launch is created. The first one by an invited workspace rewards whoever invited it. */
export async function rewardFirstLaunch(db: Db, workspaceId: string, now = new Date()): Promise<void> {
  const [row] = await db
    .update(referrals)
    .set({ launchedAt: now })
    .where(and(eq(referrals.referredWorkspaceId, workspaceId), isNull(referrals.launchedAt)))
    .returning();
  if (!row) return;
  const added = await grantBonus(db, row.referrerWorkspaceId, LAUNCH_BONUS);
  const [friend] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  await logActivity(db, {
    workspaceId: row.referrerWorkspaceId,
    level: "success",
    message:
      added > 0
        ? `${friend?.name ?? "A friend"} created their first launch. You got ${added} bonus Claude actions.`
        : `${friend?.name ?? "A friend"} created their first launch. You already have the most bonus actions invites can give.`,
    at: now,
  });
}

/** Once per workspace, for posting about Ignita on X. Returns the actions added. */
export async function claimShareBonus(db: Db, workspaceId: string, now = new Date()): Promise<number> {
  const [row] = await db
    .update(workspaces)
    .set({ sharedOnXAt: now })
    .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.sharedOnXAt)))
    .returning({ id: workspaces.id });
  if (!row) return 0;
  return grantBonus(db, workspaceId, SHARE_BONUS);
}

const PAYING = new Set(["active", "trialing", "past_due", "canceling"]);

function monthlyCents(ws: Workspace): number {
  const plan = isPlanId(ws.plan) ? PLANS[ws.plan] : PLANS.free;
  return plan.monthly * 100;
}

/** Gives the person who invited a paying friend a free month: credit on Stripe if they pay, or saved for their first paid month. */
async function rewardPaidFriend(db: Db, friendId: string, now: Date): Promise<void> {
  const [row] = await db
    .update(referrals)
    .set({ paidAt: now })
    .where(and(eq(referrals.referredWorkspaceId, friendId), isNull(referrals.paidAt)))
    .returning();
  if (!row) return;
  const [referrer] = await db.select().from(workspaces).where(eq(workspaces.id, row.referrerWorkspaceId)).limit(1);
  if (!referrer) return;
  const [friend] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, friendId)).limit(1);
  const who = friend?.name ?? "A friend you invited";

  const [given] = await db
    .select({ n: count() })
    .from(referrals)
    .where(and(eq(referrals.referrerWorkspaceId, referrer.id), inArray(referrals.reward, ["credit", "pending"])));
  if ((given?.n ?? 0) >= FREE_MONTH_CAP) {
    await db.update(referrals).set({ reward: "capped" }).where(eq(referrals.id, row.id));
    await logActivity(db, { workspaceId: referrer.id, level: "info", message: `${who} started paying. You already have the most free months invites can give.`, at: now });
    return;
  }

  const paying = planOf(referrer).id !== "free" && referrer.stripeCustomerId && PAYING.has(referrer.planStatus ?? "");
  if (paying) {
    try {
      await addCredit(referrer.stripeCustomerId!, monthlyCents(referrer), `Free month: ${who} subscribed to Ignita with your invite`);
      await db.update(referrals).set({ reward: "credit" }).where(eq(referrals.id, row.id));
      await logActivity(db, { workspaceId: referrer.id, level: "success", message: `${who} started paying. Your next month is free.`, at: now });
      return;
    } catch (err) {
      console.error("Referral credit failed, saving the free month instead", err);
    }
  }
  await db.update(workspaces).set({ freeMonthsPending: sql`${workspaces.freeMonthsPending} + 1` }).where(eq(workspaces.id, referrer.id));
  await db.update(referrals).set({ reward: "pending" }).where(eq(referrals.id, row.id));
  await logActivity(db, {
    workspaceId: referrer.id,
    level: "success",
    message: `${who} started paying. You earned a free month. It is used the next time you pick a paid plan.`,
    at: now,
  });
}

/**
 * Runs after every subscription change. A new subscription bought with saved free months uses them up.
 * A friend's first payment gives whoever invited them a free month. Free months saved while already
 * paying become Stripe credit.
 */
export async function afterSubscription(db: Db, workspaceId: string, sub: StripeSubscription, isNew: boolean, now = new Date()): Promise<void> {
  const used = Number(sub.metadata?.freeMonths ?? 0);
  if (isNew && used > 0) {
    await db
      .update(workspaces)
      .set({ freeMonthsPending: sql`max(0, ${workspaces.freeMonthsPending} - ${used})` })
      .where(eq(workspaces.id, workspaceId));
  }

  if (sub.status !== "active") return;
  await rewardPaidFriend(db, workspaceId, now);

  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!ws || ws.freeMonthsPending <= 0 || !ws.stripeCustomerId || planOf(ws).id === "free") return;
  const months = ws.freeMonthsPending;
  const [claimed] = await db
    .update(workspaces)
    .set({ freeMonthsPending: 0 })
    .where(and(eq(workspaces.id, ws.id), eq(workspaces.freeMonthsPending, months)))
    .returning({ id: workspaces.id });
  if (!claimed) return;
  try {
    await addCredit(ws.stripeCustomerId, monthlyCents(ws) * months, `${months} free month${months === 1 ? "" : "s"} from Ignita invites`);
  } catch (err) {
    console.error("Could not turn saved free months into credit", err);
    await db.update(workspaces).set({ freeMonthsPending: sql`${workspaces.freeMonthsPending} + ${months}` }).where(eq(workspaces.id, ws.id));
  }
}

export type ReferralStats = {
  joined: number;
  launched: number;
  paid: number;
  freeMonths: number;
  bonusActions: number;
  bonusEarned: number;
  freeMonthsPending: number;
  sharedOnX: boolean;
};

export async function referralStats(db: Db, workspace: Workspace): Promise<ReferralStats> {
  const mine = eq(referrals.referrerWorkspaceId, workspace.id);
  const [[joined], [launched], [paid], [months]] = await Promise.all([
    db.select({ n: count() }).from(referrals).where(mine),
    db.select({ n: count() }).from(referrals).where(and(mine, isNotNull(referrals.launchedAt))),
    db.select({ n: count() }).from(referrals).where(and(mine, isNotNull(referrals.paidAt))),
    db.select({ n: count() }).from(referrals).where(and(mine, inArray(referrals.reward, ["credit", "pending"]))),
  ]);
  return {
    joined: joined?.n ?? 0,
    launched: launched?.n ?? 0,
    paid: paid?.n ?? 0,
    freeMonths: months?.n ?? 0,
    bonusActions: workspace.bonusActions,
    bonusEarned: workspace.bonusEarned,
    freeMonthsPending: workspace.freeMonthsPending,
    sharedOnX: Boolean(workspace.sharedOnXAt),
  };
}

/** Friends who joined with this workspace's link and created a launch. */
export async function launchedFriends(db: Db, workspaceId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(referrals)
    .where(and(eq(referrals.referrerWorkspaceId, workspaceId), isNotNull(referrals.launchedAt)));
  return row?.n ?? 0;
}

/** Paid plans include every feature. On Free, each one unlocks after enough invited friends launch. */
export function featureUnlocked(workspace: Pick<Workspace, "plan" | "planStatus">, feature: Feature, friends: number): boolean {
  if (planOf(workspace).id !== "free") return true;
  const unlock = UNLOCKS.find((u) => u.feature === feature)!;
  return friends >= unlock.friends;
}

export function unlockMessage(feature: Feature): string {
  const unlock = UNLOCKS.find((u) => u.feature === feature)!;
  return `${unlock.name} is on paid plans. On Free it unlocks when ${unlock.friends} friend${unlock.friends === 1 ? "" : "s"} you invite create a launch.`;
}
