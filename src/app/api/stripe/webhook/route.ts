import { applySubscription, getSubscription, verifyWebhook } from "@/lib/billing/stripe";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Stripe calls this when someone pays, changes plan or cancels. Add it in Stripe
 * under Developers, Webhooks, and set STRIPE_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const event = verifyWebhook(raw, req.headers.get("stripe-signature"));
  if (!event) return new Response("Signature check failed.", { status: 400 });
  const db = await getDb();
  const obj = event.data.object;

  switch (event.type) {
    case "checkout.session.completed":
      if (obj.mode === "subscription" && typeof obj.subscription === "string") {
        await applySubscription(db, await getSubscription(obj.subscription));
      }
      break;
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      // Stripe can deliver events out of order, so read the subscription as it is now.
      if (typeof obj.id === "string") await applySubscription(db, await getSubscription(obj.id));
      break;
    default:
      break;
  }
  return Response.json({ received: true });
}
