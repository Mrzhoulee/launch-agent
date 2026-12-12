"use server";

import { eq } from "drizzle-orm";
import { requireWorkspace } from "@/lib/auth/session";
import { revalidatePath } from "next/cache";
import { isPlanId, PLANS } from "@/lib/billing/plans";
import { applySubscription, checkoutUrl, createCustomer, hasStripe, portalUrl, switchPlan } from "@/lib/billing/stripe";
import { planOf } from "@/lib/billing/usage";
import { workspaces } from "@/lib/db/schema";
import { claimShareBonus } from "@/lib/referrals";
import type { Result } from "./types";

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Starts Stripe checkout for a paid plan. Owners only. */
export async function startCheckoutAction(plan: string, interval: "month" | "year"): Promise<Result & { url?: string }> {
  const { db, workspace, user, role } = await requireWorkspace();
  if (role !== "owner") return { error: "Only workspace owners can change the plan." };
  if (!hasStripe()) return { error: "Payments are not set up yet. Set STRIPE_SECRET_KEY on the server." };
  if (!isPlanId(plan) || plan === "free") return { error: "Pick a paid plan." };
  if (workspace.planStatus === "comped") return { error: "Your workspace already has the Team plan for free." };
  try {
    // Already paying: change the plan in place, no second checkout.
    if (workspace.stripeSubscriptionId && planOf(workspace).id !== "free") {
      const sub = await switchPlan(workspace.stripeSubscriptionId, plan, interval === "year" ? "year" : "month");
      await applySubscription(db, sub);
      revalidatePath("/app", "layout");
      return { message: `Switched to ${PLANS[plan].name}. Stripe charges or credits the difference on your next invoice.` };
    }
    let customerId = workspace.stripeCustomerId;
    if (!customerId) {
      customerId = await createCustomer({ email: user.email, name: workspace.name, workspaceId: workspace.id });
      await db.update(workspaces).set({ stripeCustomerId: customerId }).where(eq(workspaces.id, workspace.id));
    }
    return {
      url: await checkoutUrl({
        customerId,
        workspaceId: workspace.id,
        plan,
        interval: interval === "year" ? "year" : "month",
        // Free months earned from invites while on Free start the plan as a trial.
        freeMonths: workspace.freeMonthsPending,
      }),
    };
  } catch (err) {
    return { error: reason(err) };
  }
}

/** Opens Stripe's billing page to change the card, see invoices or cancel. Owners only. */
export async function openBillingPortalAction(): Promise<Result & { url?: string }> {
  const { workspace, role } = await requireWorkspace();
  if (role !== "owner") return { error: "Only workspace owners can manage billing." };
  if (!workspace.stripeCustomerId) return { error: "There is no billing to manage yet." };
  try {
    return { url: await portalUrl(workspace.stripeCustomerId) };
  } catch (err) {
    return { error: reason(err) };
  }
}

/** Gives the one time bonus for posting about Ignita on X. */
export async function claimShareBonusAction(): Promise<Result> {
  const { db, workspace } = await requireWorkspace();
  const added = await claimShareBonus(db, workspace.id);
  revalidatePath("/app/invite");
  return added > 0 ? { message: `Thanks for sharing. You got ${added} bonus Claude actions.` } : {};
}
