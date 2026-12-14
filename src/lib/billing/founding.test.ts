import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FOUNDING, foundingActive, foundingPrice, usd } from "./founding";
import { checkoutUrl, forgetFoundingCode, foundingPromotionCode } from "./stripe";

type Call = { url: string; method: string; form: URLSearchParams; version: string | null };
let calls: Call[] = [];
let promotionCodes: Array<{ id: string; active: boolean }> = [];
let coupons: Array<{ id: string }> = [];

beforeAll(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      const call = { url: String(url), method: init.method ?? "GET", form: new URLSearchParams(typeof init.body === "string" ? init.body : ""), version: headers["stripe-version"] ?? null };
      calls.push(call);
      const path = call.url.replace("https://api.stripe.com/v1", "");
      if (path.startsWith("/promotion_codes?")) return new Response(JSON.stringify({ data: promotionCodes }));
      if (path === "/promotion_codes") return new Response(JSON.stringify({ id: "promo_founding" }));
      if (path.startsWith("/coupons?")) return new Response(JSON.stringify({ data: coupons }));
      if (path === "/coupons") return new Response(JSON.stringify({ id: FOUNDING.couponId }));
      if (path.startsWith("/prices?")) return new Response(JSON.stringify({ data: [{ id: "price_1" }] }));
      if (path === "/checkout/sessions") return new Response(JSON.stringify({ url: "https://checkout.stripe.com/x" }));
      return new Response("{}");
    }),
  );
});

beforeEach(() => {
  forgetFoundingCode();
  promotionCodes = [];
  coupons = [];
});

afterEach(() => {
  calls = [];
});

const posted = (path: string) => calls.find((c) => c.method === "POST" && c.url.endsWith(path));

describe("founding prices", () => {
  it("halves every plan and shows cents only when there are some", () => {
    expect([9, 19, 49, 90, 190, 490].map((d) => usd(foundingPrice(d)))).toEqual(["$4.50", "$9.50", "$24.50", "$45", "$95", "$245"]);
  });

  it("ends after March 31, 2027 in Bangkok", () => {
    expect(foundingActive(new Date("2027-03-31T16:59:00Z"))).toBe(true);
    expect(foundingActive(new Date("2027-03-31T17:00:00Z"))).toBe(false);
  });
});

describe("the FOUNDING code in Stripe", () => {
  it("makes the 50% off forever coupon and the code on first use, ending with the offer", async () => {
    expect(await foundingPromotionCode(new Date("2026-12-14T08:00:00Z"))).toBe("promo_founding");
    const coupon = posted("/coupons");
    expect(Object.fromEntries(coupon!.form)).toMatchObject({ id: FOUNDING.couponId, percent_off: "50", duration: "forever" });
    const code = posted("/promotion_codes");
    expect(Object.fromEntries(code!.form)).toEqual({ coupon: FOUNDING.couponId, code: "FOUNDING", expires_at: String(Math.floor(FOUNDING.endsAt.getTime() / 1000)) });
    expect(code!.version).toBe("2024-06-20");
  });

  it("reuses an active code and never remakes one that was turned off", async () => {
    promotionCodes = [{ id: "promo_live", active: true }];
    expect(await foundingPromotionCode(new Date("2026-12-14T08:00:00Z"))).toBe("promo_live");
    forgetFoundingCode();
    promotionCodes = [{ id: "promo_off", active: false }];
    expect(await foundingPromotionCode(new Date("2026-12-14T08:00:00Z"))).toBeNull();
    expect(posted("/promotion_codes")).toBeUndefined();
  });

  it("is not used after the offer ends", async () => {
    expect(await foundingPromotionCode(new Date("2027-04-01T00:00:00Z"))).toBeNull();
    expect(calls).toEqual([]);
  });

  it("is applied at checkout, and checkout still opens with a code box if Stripe refuses it", async () => {
    promotionCodes = [{ id: "promo_live", active: true }];
    await checkoutUrl({ customerId: "cus_1", workspaceId: "w1", plan: "starter", interval: "month" });
    let form = posted("/checkout/sessions")!.form;
    expect(form.get("discounts[0][promotion_code]")).toBe("promo_live");
    expect(form.get("allow_promotion_codes")).toBeNull();

    calls = [];
    forgetFoundingCode();
    vi.mocked(fetch).mockImplementationOnce(async () => new Response(JSON.stringify({ error: { message: "No permission" } }), { status: 403 }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await checkoutUrl({ customerId: "cus_1", workspaceId: "w1", plan: "starter", interval: "month" })).toBe("https://checkout.stripe.com/x");
    form = posted("/checkout/sessions")!.form;
    expect(form.get("discounts[0][promotion_code]")).toBeNull();
    expect(form.get("allow_promotion_codes")).toBe("true");
    error.mockRestore();
  });
});
