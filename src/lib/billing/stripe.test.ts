import { createHmac } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/stripe/webhook/route";
import { getDb, type Db } from "../db";
import { createWorkspace, getWorkspaceById } from "../store";
import { planOf } from "./usage";

const SECRET = "whsec_test";
let db: Db;
let wsId: string;

/** What the mocked Stripe API returns for GET /v1/subscriptions/:id. */
let current: Record<string, unknown>;

function signed(event: unknown, secret = SECRET): Request {
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return new Request("http://localhost/api/stripe/webhook", { method: "POST", body: raw, headers: { "stripe-signature": `t=${t},v1=${sig}` } });
}

function sub(fields: Record<string, unknown>) {
  return {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    cancel_at_period_end: false,
    cancel_at: null,
    items: { data: [{ id: "si_1", current_period_end: 1_800_000_000 }] },
    metadata: { workspaceId: wsId, plan: "starter" },
    ...fields,
  };
}

beforeAll(async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  db = await getDb();
  wsId = (await createWorkspace(db, { name: "Paying" })).id;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).startsWith("https://api.stripe.com/v1/subscriptions/")) return new Response(JSON.stringify(current));
      return new Response("{}", { status: 404 });
    }),
  );
});

afterEach(() => vi.mocked(fetch).mockClear());

describe("Stripe webhook", () => {
  it("rejects a request Stripe did not sign", async () => {
    const res = await POST(signed({ type: "customer.subscription.updated", data: { object: { id: "sub_1" } } }, "whsec_wrong"));
    expect(res.status).toBe(400);
  });

  it("puts the paid plan on the workspace after checkout", async () => {
    current = sub({});
    const res = await POST(signed({ type: "checkout.session.completed", data: { object: { mode: "subscription", subscription: "sub_1" } } }));
    expect(res.status).toBe(200);
    const ws = (await getWorkspaceById(db, wsId))!;
    expect(planOf(ws).id).toBe("starter");
    expect(ws.planStatus).toBe("active");
    expect(ws.planRenewsAt?.getTime()).toBe(1_800_000_000 * 1000);
  });

  it("reads the subscription as it is now, so a late event cannot undo a newer one", async () => {
    current = sub({ metadata: { workspaceId: wsId, plan: "pro" } });
    const stale = sub({ status: "incomplete", metadata: { workspaceId: wsId, plan: "starter" } });
    await POST(signed({ type: "customer.subscription.created", data: { object: stale } }));
    expect(fetch).toHaveBeenCalledWith("https://api.stripe.com/v1/subscriptions/sub_1", expect.anything());
    const ws = (await getWorkspaceById(db, wsId))!;
    expect(planOf(ws).id).toBe("pro");
    expect(ws.planStatus).toBe("active");
  });

  it("shows a scheduled cancel as ending on that date", async () => {
    current = sub({ cancel_at: 1_790_000_000, metadata: { workspaceId: wsId, plan: "pro" } });
    await POST(signed({ type: "customer.subscription.updated", data: { object: { id: "sub_1" } } }));
    const ws = (await getWorkspaceById(db, wsId))!;
    expect(ws.planStatus).toBe("canceling");
    expect(planOf(ws).id).toBe("pro");
    expect(ws.planRenewsAt?.getTime()).toBe(1_790_000_000 * 1000);
  });

  it("moves the workspace to Free when the subscription ends", async () => {
    current = sub({ status: "canceled", metadata: { workspaceId: wsId, plan: "pro" } });
    await POST(signed({ type: "customer.subscription.deleted", data: { object: { id: "sub_1" } } }));
    const ws = (await getWorkspaceById(db, wsId))!;
    expect(planOf(ws).id).toBe("free");
    expect(ws.stripeSubscriptionId).toBeNull();
  });
});
