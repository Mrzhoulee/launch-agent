import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/stripe/webhook/route";
import { signUp } from "../accounts";
import { getDb, type Db } from "../db";
import { workspaces } from "../db/schema";

const SECRET = "whsec_test";
let db: Db;
let posts: string[];
/** What Stripe has for each subscription right now. */
const stripe = new Map<string, Record<string, unknown>>();

function send(type: string, object: Record<string, unknown>): Promise<Response> {
  const raw = JSON.stringify({ type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  return POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: raw, headers: { "stripe-signature": `t=${t},v1=${sig}` } }));
}

function set(id: string, workspaceId: string, plan: string, fields: Record<string, unknown> = {}): void {
  stripe.set(id, {
    id,
    customer: "cus_1",
    status: "active",
    items: { data: [{ id: "si_1", current_period_end: 1_800_000_000, price: { id: "price_1", recurring: { interval: "month" } } }] },
    metadata: { workspaceId, plan },
    ...fields,
  });
}

const join = async (name: string) =>
  (await signUp(db, { name, email: `${name.toLowerCase()}@paid.example`, company: `${name} Co`, password: "a long enough password", timezone: "UTC" })).workspace;

beforeAll(async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("SIGNUPS_SLACK_WEBHOOK_URL", "https://hooks.slack.com/services/T0/B0/secret");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://hooks.slack.com/")) {
      posts.push(JSON.parse(String(init.body)).text);
      return new Response("ok");
    }
    const found = stripe.get(url.split("/subscriptions/")[1]?.split("?")[0] ?? "");
    return found ? new Response(JSON.stringify(found)) : new Response("{}", { status: 404 });
  });
  db = await getDb();
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  posts = [];
});

describe("telling Slack about payments", () => {
  it("sends one message for a purchase, though Stripe sends three events", async () => {
    const ws = await join("Maya");
    set("sub_maya", ws.id, "team");
    const all = await Promise.all([
      send("checkout.session.completed", { mode: "subscription", subscription: "sub_maya" }),
      send("customer.subscription.created", { id: "sub_maya" }),
      send("customer.subscription.updated", { id: "sub_maya" }),
    ]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(posts).toEqual(["*Maya Co* started the Team plan, paid monthly\nBy: Maya, maya@paid.example"]);
  });

  it("stays quiet for renewals, plan switches and cancellations, then tells you when they come back", async () => {
    const ws = await join("Noah");
    set("sub_noah", ws.id, "starter");
    await send("customer.subscription.created", { id: "sub_noah" });
    expect(posts).toHaveLength(1);

    await send("customer.subscription.updated", { id: "sub_noah" });
    set("sub_noah", ws.id, "pro");
    await send("customer.subscription.updated", { id: "sub_noah" });
    set("sub_noah", ws.id, "pro", { status: "canceled" });
    await send("customer.subscription.deleted", { id: "sub_noah" });
    expect(posts).toHaveLength(1);

    set("sub_noah_2", ws.id, "starter");
    await send("customer.subscription.created", { id: "sub_noah_2" });
    expect(posts).toHaveLength(2);
    expect(posts[1]).toContain("*Noah Co* started the Starter plan");
  });

  it("stays quiet when someone who paid before the alerts renews", async () => {
    const ws = await join("Vera");
    await db.update(workspaces).set({ plan: "pro", planStatus: "active", stripeSubscriptionId: "sub_vera" }).where(eq(workspaces.id, ws.id));
    set("sub_vera", ws.id, "pro");
    await send("customer.subscription.updated", { id: "sub_vera" });
    expect(posts).toEqual([]);
  });

  it("waits for a first payment that needs another try", async () => {
    const ws = await join("Iris");
    set("sub_iris", ws.id, "starter", { status: "incomplete" });
    await send("customer.subscription.created", { id: "sub_iris" });
    expect(posts).toEqual([]);
    set("sub_iris", ws.id, "starter");
    await send("customer.subscription.updated", { id: "sub_iris" });
    expect(posts).toHaveLength(1);
  });
});
