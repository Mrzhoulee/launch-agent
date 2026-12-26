import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { checkoutUrl, type StripeSubscription } from "./billing/stripe";
import { chargeClaude, LimitError, refundClaude } from "./billing/usage";
import { getDb, type Db } from "./db";
import { referrals, workspaces, type Workspace } from "./db/schema";
import {
  afterSubscription,
  BONUS_CAP,
  claimShareBonus,
  featureUnlocked,
  findReferrer,
  grantBonus,
  LAUNCH_BONUS,
  recordSignupReferral,
  referralCodeFor,
  rewardFirstLaunch,
  WELCOME_BONUS,
} from "./referrals";
import { createWorkspace, getWorkspaceById } from "./store";

let db: Db;
let calls: Array<{ url: string; form: URLSearchParams }> = [];

async function ws(id: string): Promise<Workspace> {
  return (await getWorkspaceById(db, id))!;
}

function sub(workspaceId: string, fields: Partial<StripeSubscription> = {}): StripeSubscription {
  return { id: `sub_${workspaceId}`, customer: `cus_${workspaceId}`, status: "active", metadata: { workspaceId, plan: "starter" }, ...fields };
}

beforeAll(async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  db = await getDb();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), form: new URLSearchParams(typeof init.body === "string" ? init.body : "") });
      if (String(url).includes("/v1/prices")) return new Response(JSON.stringify({ data: [{ id: "price_1" }] }));
      if (String(url).includes("/v1/checkout/sessions")) return new Response(JSON.stringify({ url: "https://checkout.stripe.com/x" }));
      return new Response("{}");
    }),
  );
});

beforeEach(() => {
  calls = [];
});

describe("invite links", () => {
  it("gives each workspace one code and finds it again", async () => {
    const owner = await createWorkspace(db, { name: "Acme Labs" });
    const code = await referralCodeFor(db, owner);
    expect(code).toMatch(/^acmelabs-[a-z0-9]{5}$/);
    expect(await referralCodeFor(db, await ws(owner.id))).toBe(code);
    expect((await findReferrer(db, code.toUpperCase()))?.id).toBe(owner.id);
    expect(await findReferrer(db, "nope")).toBeNull();
  });

  it("gives a friend who signs up the welcome bonus and links them to the inviter", async () => {
    const owner = await createWorkspace(db, { name: "Inviter" });
    const code = await referralCodeFor(db, owner);
    const friend = await createWorkspace(db, { name: "Friend" });
    expect(await recordSignupReferral(db, friend, code)).toBe(true);
    expect(await recordSignupReferral(db, friend, code)).toBe(false);
    const after = await ws(friend.id);
    expect(after.referredBy).toBe(owner.id);
    expect(after.bonusActions).toBe(WELCOME_BONUS);
  });

  it("ignores a workspace's own code", async () => {
    const owner = await createWorkspace(db, { name: "Self" });
    const code = await referralCodeFor(db, owner);
    expect(await recordSignupReferral(db, await ws(owner.id), code)).toBe(false);
  });

  it("rewards the inviter once, on the friend's first launch", async () => {
    const owner = await createWorkspace(db, { name: "Rewarded" });
    const friend = await createWorkspace(db, { name: "Launcher" });
    await recordSignupReferral(db, friend, await referralCodeFor(db, owner));
    await rewardFirstLaunch(db, friend.id);
    await rewardFirstLaunch(db, friend.id);
    expect((await ws(owner.id)).bonusActions).toBe(LAUNCH_BONUS);
  });

  it("never gives more bonus actions than the cap", async () => {
    const owner = await createWorkspace(db, { name: "Capped" });
    await db.update(workspaces).set({ bonusEarned: BONUS_CAP - 4 }).where(eq(workspaces.id, owner.id));
    expect(await grantBonus(db, owner.id, 10)).toBe(4);
    expect(await grantBonus(db, owner.id, 10)).toBe(0);
    expect((await ws(owner.id)).bonusActions).toBe(4);
  });

  it("pays the X post bonus only once", async () => {
    const owner = await createWorkspace(db, { name: "Poster" });
    expect(await claimShareBonus(db, owner.id)).toBe(5);
    expect(await claimShareBonus(db, owner.id)).toBe(0);
  });
});

describe("bonus actions", () => {
  it("are spent after the monthly allowance and come back on a refund", async () => {
    const owner = await createWorkspace(db, { name: "Spender" });
    await grantBonus(db, owner.id, 3);
    for (let i = 0; i < 10; i++) await chargeClaude(owner.id);
    expect((await ws(owner.id)).bonusActions).toBe(3);
    await chargeClaude(owner.id);
    expect((await ws(owner.id)).bonusActions).toBe(2);
    await refundClaude(owner.id);
    expect((await ws(owner.id)).bonusActions).toBe(3);
    await expect(chargeClaude(owner.id, 4)).rejects.toBeInstanceOf(LimitError);
    await expect(chargeClaude(owner.id, 4)).rejects.toThrow("invite a friend");
  });
});

describe("free months", () => {
  it("credits a paying inviter on Stripe once, when the friend pays", async () => {
    const owner = await createWorkspace(db, { name: "Payer" });
    await db
      .update(workspaces)
      .set({ plan: "starter", planStatus: "active", stripeCustomerId: "cus_owner", stripeSubscriptionId: "sub_owner" })
      .where(eq(workspaces.id, owner.id));
    const friend = await createWorkspace(db, { name: "Paying friend" });
    await recordSignupReferral(db, friend, await referralCodeFor(db, owner));

    await afterSubscription(db, friend.id, sub(friend.id, { status: "trialing" }), true);
    expect(calls).toHaveLength(0);

    await afterSubscription(db, friend.id, sub(friend.id), false);
    await afterSubscription(db, friend.id, sub(friend.id), false);
    const credits = calls.filter((c) => c.url.endsWith("/v1/customers/cus_owner/balance_transactions"));
    expect(credits).toHaveLength(1);
    expect(credits[0]!.form.get("amount")).toBe("-900");
    const [row] = await db.select().from(referrals).where(eq(referrals.referredWorkspaceId, friend.id));
    expect(row?.reward).toBe("credit");
  });

  it("saves the free month for an inviter on Free, then starts their plan with it as a trial", async () => {
    const owner = await createWorkspace(db, { name: "Free inviter" });
    const friend = await createWorkspace(db, { name: "Their friend" });
    await recordSignupReferral(db, friend, await referralCodeFor(db, owner));
    await afterSubscription(db, friend.id, sub(friend.id), true);
    expect((await ws(owner.id)).freeMonthsPending).toBe(1);

    await checkoutUrl({ customerId: "cus_free", workspaceId: owner.id, plan: "starter", interval: "month", freeMonths: 1 });
    const checkout = calls.find((c) => c.url.endsWith("/v1/checkout/sessions"))!;
    expect(checkout.form.get("subscription_data[trial_period_days]")).toBe("30");
    expect(checkout.form.get("subscription_data[metadata][freeMonths]")).toBe("1");

    const own = sub(owner.id, { status: "trialing", metadata: { workspaceId: owner.id, plan: "starter", freeMonths: "1" } });
    await afterSubscription(db, owner.id, own, true);
    await afterSubscription(db, owner.id, own, false);
    expect((await ws(owner.id)).freeMonthsPending).toBe(0);
  });
});

describe("unlocks", () => {
  it("opens features on Free after enough friends launch, and always on paid plans", () => {
    const free = { plan: "free", planStatus: null };
    expect(featureUnlocked(free, "recap", 0)).toBe(false);
    expect(featureUnlocked(free, "recap", 1)).toBe(true);
    expect(featureUnlocked(free, "war_room", 4)).toBe(false);
    expect(featureUnlocked({ plan: "starter", planStatus: "active" }, "war_room", 0)).toBe(true);
  });
});
