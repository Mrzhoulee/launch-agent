import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { appUrl } from "../config";
import type { Db } from "../db";
import { workspaces } from "../db/schema";
import { requestJson } from "../integrations/http";
import { alertPaid } from "../owner-alerts";
import { FOUNDING, foundingActive } from "./founding";
import { isPlanId, PLANS, type PlanId } from "./plans";
import { planOf } from "./usage";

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

function stripe<T>(path: string, init: { method?: string; form?: Record<string, string>; version?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { authorization: `Bearer ${secretKey()}` };
  if (init.version) headers["stripe-version"] = init.version;
  return requestJson<T>("Stripe", `${API}${path}`, { method: init.method ?? (init.form ? "POST" : "GET"), headers, form: init.form });
}

export type StripeSubscription = {
  id: string;
  status: string;
  customer: string;
  cancel_at_period_end?: boolean;
  /** Set when the subscription is scheduled to end, however it was canceled. */
  cancel_at?: number | null;
  current_period_end?: number;
  items?: { data?: { id: string; current_period_end?: number; price?: { id: string; recurring?: { interval?: string } | null } }[] };
  metadata?: Record<string, string>;
};

type Interval = "month" | "year";

/** Prices are made once per plan, period and amount, then reused. A new amount in plans.ts makes a new price; current subscribers keep theirs. */
const priceCache = new Map<string, string>();

async function priceFor(plan: Exclude<PlanId, "free">, interval: Interval): Promise<string> {
  const p = PLANS[plan];
  const cents = (interval === "year" ? p.yearly : p.monthly) * 100;
  const key = `ignita_${plan}_${interval}_${cents}`;
  const cached = priceCache.get(key);
  if (cached) return cached;

  const found = await stripe<{ data: { id: string }[] }>(`/prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(key)}`);
  let id = found.data[0]?.id;
  if (!id) {
    const product = await stripe<{ id: string }>("/products", { form: { name: `Ignita ${p.name}`, "metadata[plan]": plan } });
    const price = await stripe<{ id: string }>("/prices", {
      form: {
        product: product.id,
        currency: "usd",
        unit_amount: String(cents),
        "recurring[interval]": interval,
        lookup_key: key,
        "metadata[plan]": plan,
      },
    });
    id = price.id;
  }
  priceCache.set(key, id);
  return id;
}

let portalConfig: string | null = null;

/** The billing portal needs a configuration. Uses the default one if it exists, otherwise makes one. */
async function portalConfiguration(): Promise<string> {
  if (portalConfig) return portalConfig;
  const list = await stripe<{ data: { id: string; is_default: boolean; metadata?: Record<string, string> }[] }>("/billing_portal/configurations?active=true&limit=20");
  const existing = list.data.find((c) => c.is_default) ?? list.data.find((c) => c.metadata?.app === "ignita");
  if (existing) return (portalConfig = existing.id);
  const made = await stripe<{ id: string }>("/billing_portal/configurations", {
    form: {
      "metadata[app]": "ignita",
      "business_profile[headline]": "Manage your Ignita plan",
      "features[invoice_history][enabled]": "true",
      "features[payment_method_update][enabled]": "true",
      "features[customer_update][enabled]": "true",
      "features[customer_update][allowed_updates][]": "email",
      "features[subscription_cancel][enabled]": "true",
      "features[subscription_cancel][mode]": "at_period_end",
    },
  });
  return (portalConfig = made.id);
}

let foundingCache: { id: string | null; at: number } | null = null;

/** For tests. */
export function forgetFoundingCode(): void {
  foundingCache = null;
}

/**
 * The id of the FOUNDING promotion code, or null when the offer has ended or the code was turned off in Stripe.
 * The first checkout makes the 50% off forever coupon and the code, which stops working at the end of the offer.
 */
export async function foundingPromotionCode(now = new Date()): Promise<string | null> {
  if (!foundingActive(now)) return null;
  if (foundingCache && now.getTime() - foundingCache.at < 10 * 60_000) return foundingCache.id;
  const found = await stripe<{ data: { id: string; active: boolean }[] }>(`/promotion_codes?code=${FOUNDING.code}&limit=10`);
  let id = found.data.find((p) => p.active)?.id ?? null;
  // A code that exists but is not active was turned off on purpose. Only make one when there is none at all.
  if (!id && found.data.length === 0) {
    const coupons = await stripe<{ data: { id: string }[] }>("/coupons?limit=100");
    if (!coupons.data.some((c) => c.id === FOUNDING.couponId)) {
      await stripe("/coupons", {
        form: { id: FOUNDING.couponId, percent_off: String(FOUNDING.percentOff), duration: "forever", name: "Founding offer" },
      });
    }
    const made = await stripe<{ id: string }>("/promotion_codes", {
      form: { coupon: FOUNDING.couponId, code: FOUNDING.code, expires_at: String(Math.floor(FOUNDING.endsAt.getTime() / 1000)) },
      // Newer API versions moved the coupon under "promotion". This one keeps the request the same on every account.
      version: "2024-06-20",
    });
    id = made.id;
  }
  foundingCache = { id, at: now.getTime() };
  return id;
}

export async function createCustomer(input: { email: string; name: string; workspaceId: string }): Promise<string> {
  const customer = await stripe<{ id: string }>("/customers", {
    form: { email: input.email, name: input.name, "metadata[workspaceId]": input.workspaceId },
  });
  return customer.id;
}

export async function checkoutUrl(input: {
  customerId: string;
  workspaceId: string;
  plan: Exclude<PlanId, "free">;
  interval: Interval;
  /** Free months earned from referrals while on Free. They start the plan as a trial. */
  freeMonths?: number;
}): Promise<string> {
  const form: Record<string, string> = {
    mode: "subscription",
    customer: input.customerId,
    client_reference_id: input.workspaceId,
    success_url: `${appUrl()}/app/billing?paid=1`,
    cancel_url: `${appUrl()}/app/billing`,
    "line_items[0][quantity]": "1",
    "line_items[0][price]": await priceFor(input.plan, input.interval),
    "subscription_data[metadata][workspaceId]": input.workspaceId,
    "subscription_data[metadata][plan]": input.plan,
  };
  // FOUNDING is applied for them. Stripe allows either an applied code or a code box, not both.
  let promo: string | null = null;
  try {
    promo = await foundingPromotionCode();
  } catch (err) {
    // Never block a payment over the discount. They can still type a code at checkout.
    console.error("FOUNDING code unavailable", err);
  }
  if (promo) form["discounts[0][promotion_code]"] = promo;
  else form.allow_promotion_codes = "true";
  const months = Math.min(Math.max(Math.floor(input.freeMonths ?? 0), 0), 12);
  if (months > 0) {
    form["subscription_data[trial_period_days]"] = String(months * 30);
    form["subscription_data[metadata][freeMonths]"] = String(months);
  }
  const session = await stripe<{ url: string }>("/checkout/sessions", { form });
  return session.url;
}

/** Puts money on a customer's Stripe balance. Stripe takes it off their next invoices. */
export async function addCredit(customerId: string, cents: number, description: string): Promise<void> {
  await stripe(`/customers/${encodeURIComponent(customerId)}/balance_transactions`, {
    form: { amount: String(-Math.abs(Math.round(cents))), currency: "usd", description },
  });
}

/** Moves a running subscription to another plan or period. Stripe charges or credits the difference on the next invoice. */
export async function switchPlan(subscriptionId: string, plan: Exclude<PlanId, "free">, interval: Interval): Promise<StripeSubscription> {
  const sub = await getSubscription(subscriptionId);
  const item = sub.items?.data?.[0];
  if (!item) throw new Error("That subscription has no plan to change. Open Manage billing instead.");
  return stripe<StripeSubscription>(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    form: {
      "items[0][id]": item.id,
      "items[0][price]": await priceFor(plan, interval),
      proration_behavior: "create_prorations",
      cancel_at_period_end: "false",
      "metadata[plan]": plan,
    },
  });
}

export async function portalUrl(customerId: string): Promise<string> {
  const session = await stripe<{ url: string }>("/billing_portal/sessions", {
    form: { customer: customerId, return_url: `${appUrl()}/app/billing`, configuration: await portalConfiguration() },
  });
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
  const ending = Boolean(sub.cancel_at_period_end || sub.cancel_at);
  const periodEnd = sub.cancel_at ?? sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  const renews = periodEnd ? new Date(periodEnd * 1000) : null;

  const isNew = ws.stripeSubscriptionId !== sub.id;
  const wasPaying = planOf(ws).id !== "free";
  if (ws.stripeSubscriptionId && isNew) {
    // An older subscription ending changes nothing. A new one takes over and the old one stops.
    if (ended) return;
    const old = ws.stripeSubscriptionId;
    await db
      .update(workspaces)
      .set({ plan, planStatus: sub.status, planRenewsAt: renews, stripeSubscriptionId: sub.id, stripeCustomerId: sub.customer })
      .where(eq(workspaces.id, ws.id));
    await cancelSubscription(old).catch(() => undefined);
  } else {
    await db
      .update(workspaces)
      .set({
        plan: ended ? "free" : plan,
        planStatus: ended ? null : ending ? "canceling" : sub.status,
        planRenewsAt: ended ? null : renews,
        stripeSubscriptionId: ended ? null : sub.id,
        stripeCustomerId: sub.customer,
      })
      .where(eq(workspaces.id, ws.id));
  }

  if (!ended) {
    if (isNew || !wasPaying) await alertPaid(db, ws, sub, plan);
    // Referral rewards. Loaded here so this file and referrals.ts do not import each other at start.
    const { afterSubscription } = await import("../referrals");
    await afterSubscription(db, ws.id, sub, isNew);
  }
}
