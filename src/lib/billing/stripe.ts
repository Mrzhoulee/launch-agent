import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { appUrl } from "../config";
import type { Db } from "../db";
import { workspaces } from "../db/schema";
import { requestJson } from "../integrations/http";
import { isPlanId, PLANS, type PlanId } from "./plans";

/**
 * Billing through Stripe, with your own Stripe account (STRIPE_SECRET_KEY).
 * Prices are sent with each checkout, so nothing needs setting up in Stripe
 * first. The webhook keeps each workspace's plan in step with its subscription.
 */

const API = "https://api.stripe.com/v1";

export function hasStripe(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

function secretKey(): string {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Payments are not set up yet. Set STRIPE_SECRET_KEY on the server.");
  return key;
}

function stripe<T>(path: string, init: { method?: string; form?: Record<string, string> } = {}): Promise<T> {
  return requestJson<T>("Stripe", `${API}${path}`, { method: init.method ?? (init.form ? "POST" : "GET"), headers: { authorization: `Bearer ${secretKey()}` }, form: init.form });
}

export type StripeSubscription = {
  id: string;
  status: string;
  customer: string;
  current_period_end?: number;
  items?: { data?: { current_period_end?: number }[] };
  metadata?: Record<string, string>;
};

export async function createCustomer(input: { email: string; name: string; workspaceId: string }): Promise<string> {
  const customer = await stripe<{ id: string }>("/customers", {
    form: { email: input.email, name: input.name, "metadata[workspaceId]": input.workspaceId },
  });
  return customer.id;
}

export async function checkoutUrl(input: { customerId: string; workspaceId: string; plan: Exclude<PlanId, "free">; interval: "month" | "year" }): Promise<string> {
  const plan = PLANS[input.plan];
  const cents = (input.interval === "year" ? plan.yearly : plan.monthly) * 100;
  const session = await stripe<{ url: string }>("/checkout/sessions", {
    form: {
      mode: "subscription",
      customer: input.customerId,
      client_reference_id: input.workspaceId,
      success_url: `${appUrl()}/app/billing?paid=1`,
      cancel_url: `${appUrl()}/app/billing`,
      allow_promotion_codes: "true",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(cents),
      "line_items[0][price_data][recurring][interval]": input.interval,
      "line_items[0][price_data][product_data][name]": `Launch Agent ${plan.name}`,
      "subscription_data[metadata][workspaceId]": input.workspaceId,
      "subscription_data[metadata][plan]": input.plan,
    },
  });
  return session.url;
}

export async function portalUrl(customerId: string): Promise<string> {
  const session = await stripe<{ url: string }>("/billing_portal/sessions", { form: { customer: customerId, return_url: `${appUrl()}/app/billing` } });
  return session.url;
}

export function getSubscription(id: string): Promise<StripeSubscription> {
  return stripe<StripeSubscription>(`/subscriptions/${encodeURIComponent(id)}`);
}

/** Ends a subscription now. Unused time goes back to the customer as credit. */
export function cancelSubscription(id: string): Promise<unknown> {
  return stripe(`/subscriptions/${encodeURIComponent(id)}?prorate=true&invoice_now=true`, { method: "DELETE" });
}

/** Checks the Stripe-Signature header. Returns the event, or null when it was not sent by Stripe. */
export function verifyWebhook(raw: string, header: string | null): { type: string; data: { object: Record<string, unknown> } } | null {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return null;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || sigs.length === 0) return null;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return null;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  const ok = sigs.some((s) => {
    const given = Buffer.from(s);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!ok) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const ENDED = new Set(["canceled", "incomplete_expired", "unpaid"]);

/** Puts a subscription's plan and status on its workspace. A new paid plan replaces the old subscription. */
export async function applySubscription(db: Db, sub: StripeSubscription): Promise<void> {
  const workspaceId = sub.metadata?.workspaceId;
  const plan = sub.metadata?.plan ?? "";
  if (!workspaceId || !isPlanId(plan)) return;
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!ws) return;
  const ended = ENDED.has(sub.status);
  const periodEnd = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  const renews = periodEnd ? new Date(periodEnd * 1000) : null;

  if (ws.stripeSubscriptionId && ws.stripeSubscriptionId !== sub.id) {
    // An older subscription ending changes nothing. A new one takes over and the old one stops.
    if (ended) return;
    const old = ws.stripeSubscriptionId;
    await db
      .update(workspaces)
      .set({ plan, planStatus: sub.status, planRenewsAt: renews, stripeSubscriptionId: sub.id, stripeCustomerId: sub.customer })
      .where(eq(workspaces.id, ws.id));
    await cancelSubscription(old).catch(() => undefined);
    return;
  }

  await db
    .update(workspaces)
    .set({
      plan: ended ? "free" : plan,
      planStatus: ended ? null : sub.status,
      planRenewsAt: ended ? null : renews,
      stripeSubscriptionId: ended ? null : sub.id,
      stripeCustomerId: sub.customer,
    })
    .where(eq(workspaces.id, ws.id));
}
