import { and, count, eq, gte, inArray, isNull, gt, sql } from "drizzle-orm";
import { foundingHint } from "./founding";
import { getDb, type Db } from "../db";
import { invites, launches, memberships, usage, workspaces, type Workspace } from "../db/schema";
import { CATALOG, isEnabled } from "../integrations/catalog";
import type { IntegrationId } from "../types";
import { canUseTool, PLANS, type Plan, type PlanId } from "./plans";

/** Thrown when a workspace reaches a limit of its plan. The message says what to do. */
export class LimitError extends Error {}

/** Subscriptions in these states keep their plan. Anything else falls back to Free. */
const PAID_STATES = new Set(["active", "trialing", "past_due", "canceling", "comped"]);

export function planOf(workspace: Pick<Workspace, "plan" | "planStatus">): Plan {
  const id = (workspace.plan ?? "free") as PlanId;
  if (id === "free" || !PLANS[id]) return PLANS.free;
  return workspace.planStatus && PAID_STATES.has(workspace.planStatus) ? PLANS[id] : PLANS.free;
}

/** True when the workspace's plan includes this tool. Free has 8 tools, paid plans have all of them. */
export function toolAllowed(workspace: Pick<Workspace, "plan" | "planStatus">, id: IntegrationId): boolean {
  return isEnabled(id) && canUseTool(planOf(workspace), id);
}

/** Keeps only the tools the workspace's plan includes. */
export function allowedTools(workspace: Pick<Workspace, "plan" | "planStatus">, ids: IntegrationId[]): IntegrationId[] {
  return ids.filter((id) => toolAllowed(workspace, id));
}

export function lockedToolMessage(id: IntegrationId): string {
  if (!isEnabled(id)) return `${CATALOG[id].name} is turned off for now.`;
  return `${CATALOG[id].name} is on Starter and up. Upgrade on the Billing page to use it.${foundingHint()}`;
}

/** Calendar month in UTC, like 2026-12. Claude actions reset on the 1st. */
export function monthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/** The day Claude actions reset, like January 1. */
export function nextMonthStart(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(d);
}

export async function claudeActionsUsed(db: Db, workspaceId: string, now = new Date()): Promise<number> {
  const [row] = await db.select({ n: usage.claudeActions }).from(usage).where(eq(usage.id, `${workspaceId}:${monthKey(now)}`)).limit(1);
  return row?.n ?? 0;
}

/** This month's Claude actions for one meter, monthly and bonus ones together. It is full exactly when nothing is left. */
export async function claudeActionsTotal(db: Db, workspace: Workspace, now = new Date()): Promise<{ used: number; limit: number }> {
  const [row] = await db
    .select({ fromPlan: usage.claudeActions, fromBonus: usage.bonusUsed })
    .from(usage)
    .where(eq(usage.id, `${workspace.id}:${monthKey(now)}`))
    .limit(1);
  const { fromPlan, fromBonus } = row ?? { fromPlan: 0, fromBonus: 0 };
  // After a move to a smaller plan, more can be used than the plan has now.
  return { used: fromPlan + fromBonus, limit: Math.max(planOf(workspace).claudeActions, fromPlan) + fromBonus + workspace.bonusActions };
}

function outOfActions(plan: Plan, now: Date): string {
  return `You have used all ${plan.claudeActions.toLocaleString("en-US")} Claude actions on the ${plan.name} plan this month. Upgrade on the Billing page, invite a friend on the Invite page for more, or wait until ${nextMonthStart(now)}.${plan.id === "free" ? foundingHint(now) : ""}`;
}

/**
 * Counts one or more Claude actions for a workspace, or throws LimitError when
 * the plan's monthly allowance and any bonus actions are used up. Bonus actions
 * from invites are spent only after the monthly allowance. Call it right before asking Claude.
 */
export async function chargeClaude(workspaceId: string, units = 1): Promise<void> {
  const db = await getDb();
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!ws) throw new LimitError("That workspace no longer exists.");
  const plan = planOf(ws);
  const now = new Date();
  const used = await claudeActionsUsed(db, workspaceId, now);
  const fromPlan = Math.max(0, Math.min(units, plan.claudeActions - used));
  const fromBonus = units - fromPlan;
  if (fromBonus > 0) {
    const [took] = await db
      .update(workspaces)
      .set({ bonusActions: sql`${workspaces.bonusActions} - ${fromBonus}` })
      .where(and(eq(workspaces.id, workspaceId), gte(workspaces.bonusActions, fromBonus)))
      .returning({ id: workspaces.id });
    if (!took) {
      throw new LimitError(outOfActions(plan, now));
    }
  }
  const id = `${workspaceId}:${monthKey(now)}`;
  await db
    .insert(usage)
    .values({ id, workspaceId, month: monthKey(now), claudeActions: fromPlan, bonusUsed: fromBonus, updatedAt: now })
    .onConflictDoUpdate({
      target: usage.id,
      set: { claudeActions: sql`${usage.claudeActions} + ${fromPlan}`, bonusUsed: sql`${usage.bonusUsed} + ${fromBonus}`, updatedAt: now },
    });
}

/** Gives back a Claude action that was counted for a call that then failed. Bonus actions go back first, since they are spent last. */
export async function refundClaude(workspaceId: string, units = 1): Promise<void> {
  const db = await getDb();
  const id = `${workspaceId}:${monthKey()}`;
  const [row] = await db.select({ bonusUsed: usage.bonusUsed }).from(usage).where(eq(usage.id, id)).limit(1);
  const toBonus = Math.min(units, row?.bonusUsed ?? 0);
  if (toBonus > 0) {
    await db.update(usage).set({ bonusUsed: sql`max(${usage.bonusUsed} - ${toBonus}, 0)` }).where(eq(usage.id, id));
    await db.update(workspaces).set({ bonusActions: sql`${workspaces.bonusActions} + ${toBonus}` }).where(eq(workspaces.id, workspaceId));
  }
  const rest = units - toBonus;
  if (rest > 0) {
    await db.update(usage).set({ claudeActions: sql`max(${usage.claudeActions} - ${rest}, 0)` }).where(eq(usage.id, id));
  }
}

export async function claudeActionsLeft(db: Db, workspace: Workspace): Promise<number> {
  return Math.max(0, planOf(workspace).claudeActions - (await claudeActionsUsed(db, workspace.id)));
}

/** True when a Free workspace has nothing left, monthly or bonus, so Claude cannot write for it until it upgrades. */
export async function outOfFreeActions(db: Db, workspace: Workspace): Promise<boolean> {
  if (planOf(workspace).id !== "free" || workspace.bonusActions > 0) return false;
  return (await claudeActionsLeft(db, workspace)) <= 0;
}

/** Says no before work that runs after the page has moved on, where a limit would come too late to show. */
export async function assertClaudeRoom(db: Db, workspace: Workspace): Promise<void> {
  if ((await claudeActionsLeft(db, workspace)) + workspace.bonusActions <= 0) throw new LimitError(outOfActions(planOf(workspace), new Date()));
}

export async function activeLaunchCount(db: Db, workspaceId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(launches)
    .where(and(eq(launches.workspaceId, workspaceId), inArray(launches.status, ["active", "paused"])));
  return row?.n ?? 0;
}

/** Throws LimitError when the plan has no room for another running launch. */
export async function assertLaunchRoom(db: Db, workspace: Workspace): Promise<void> {
  const plan = planOf(workspace);
  if (plan.launches === null) return;
  if ((await activeLaunchCount(db, workspace.id)) >= plan.launches) {
    throw new LimitError(
      `The ${plan.name} plan runs ${plan.launches} ${plan.launches === 1 ? "launch" : "launches"} at a time. Archive a finished launch or upgrade on the Billing page.${plan.id === "free" ? foundingHint() : ""}`,
    );
  }
}

export async function seatCount(db: Db, workspaceId: string): Promise<number> {
  const [members] = await db.select({ n: count() }).from(memberships).where(eq(memberships.workspaceId, workspaceId));
  const [open] = await db
    .select({ n: count() })
    .from(invites)
    .where(and(eq(invites.workspaceId, workspaceId), isNull(invites.usedAt), gt(invites.expiresAt, new Date())));
  return (members?.n ?? 0) + (open?.n ?? 0);
}

/** Throws LimitError when inviting one more person would go over the plan. */
export async function assertSeatRoom(db: Db, workspace: Workspace): Promise<void> {
  const plan = planOf(workspace);
  if (plan.seats === null) return;
  if ((await seatCount(db, workspace.id)) >= plan.seats) {
    throw new LimitError(`The ${plan.name} plan has room for ${plan.seats} people, counting open invites. Upgrade on the Billing page to add more.${plan.id === "free" ? foundingHint() : ""}`);
  }
}
