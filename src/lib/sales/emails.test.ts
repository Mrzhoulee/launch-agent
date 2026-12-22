import { describe, expect, it } from "vitest";
import { emailsOnPage, pickEmail } from "./emails";

/** Writes an address the way Cloudflare hides it on a page. */
function cfEncode(email: string, key = 0x42): string {
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return hex(key) + [...email].map((c) => hex(c.charCodeAt(0) ^ key)).join("");
}

describe("emailsOnPage", () => {
  it("finds mailto links and plain text addresses, lowercase and once each", () => {
    const html = `<a href="mailto:Sales@Shop.com?subject=Hi">Email us</a><p>Write to hello@shop.co.th or sales@shop.com today.</p>`;
    expect(emailsOnPage(html)).toEqual(["sales@shop.com", "hello@shop.co.th"]);
  });

  it("decodes addresses hidden by Cloudflare", () => {
    const html = `<a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${cfEncode("info@siam.shop")}">[email&#160;protected]</a>
      <a href="/cdn-cgi/l/email-protection#${cfEncode("team@siam.shop", 0x1f)}">Contact</a>`;
    expect(emailsOnPage(html)).toEqual(["info@siam.shop", "team@siam.shop"]);
  });

  it("reads addresses written with [at] and [dot], encoded @ signs and encoded mailto links", () => {
    const html = `<p>sales [at] thaigoods [dot] com</p><p>owner(at)thaigoods.com</p><p>care&#64;thaigoods.com</p><a href="mailto:ops%40thaigoods.com">x</a>`;
    expect(emailsOnPage(html)).toEqual(["ops@thaigoods.com", "sales@thaigoods.com", "owner@thaigoods.com", "care@thaigoods.com"]);
  });
});

describe("pickEmail", () => {
  it("drops images, no reply, example and platform addresses", () => {
    expect(pickEmail(["logo@2x.png", "noreply@shop.com", "you@example.com", "help@ebay.com", "support@etsy.com", "x@sentry.wixpress.com"], "https://shop.com")).toBeNull();
  });

  it("prefers an address on the person's own site", () => {
    expect(pickEmail(["somchai@gmail.com", "hello@siam.shop"], "https://www.siam.shop/about")).toBe("hello@siam.shop");
  });

  it("keeps a personal address when it is the only one", () => {
    expect(pickEmail(["help@ebay.com", "somchai.store@gmail.com"], "https://www.ebay.com/usr/somchai")).toBe("somchai.store@gmail.com");
  });
});
