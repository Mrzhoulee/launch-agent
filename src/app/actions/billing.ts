"use server";

import { eq } from "drizzle-orm";
import { requireWorkspace } from "@/lib/auth/session";
import { isPlanId } from "@/lib/billing/plans";
import { checkoutUrl, createCustomer, hasStripe, portalUrl } from "@/lib/billing/stripe";
import { planOf } from "@/lib/billing/usage";
import { workspaces } from "@/lib/db/schema";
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
  if (planOf(workspace).id === plan) return { error: "You are already on this plan." };
  try {
    let customerId = workspace.stripeCustomerId;
    if (!customerId) {
      customerId = await createCustomer({ email: user.email, name: workspace.name, workspaceId: workspace.id });
      await db.update(workspaces).set({ stripeCustomerId: customerId }).where(eq(workspaces.id, workspace.id));
    }
    return { url: await checkoutUrl({ customerId, workspaceId: workspace.id, plan, interval: interval === "year" ? "year" : "month" }) };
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
