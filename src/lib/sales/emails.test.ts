import { describe, expect, it, vi } from "vitest";
import { PageError } from "../page-reader";
import { emailsOnPage, findEmail, pickEmail, searchMessage } from "./emails";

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

describe("findEmail", () => {
  const ws = { id: "wks_test" };
  const person = { name: "Thai Shop", link: "https://thaishop.com", notes: "Sells Thai snacks on eBay." };
  const long = "<p>" + "We ship Thai snacks to every country. ".repeat(40) + "</p>";

  function pages(map: Record<string, string | Error>) {
    return vi.fn(async (link: string) => {
      const page = map[link];
      if (page === undefined) throw new PageError("The page answered with error 404. Check that it is public.");
      if (page instanceof Error) throw page;
      return { url: link, html: page };
    });
  }
  function claude(answer: { email: string; source: string }) {
    return vi.fn(async (_opts: { prompt: string; webSearch?: { maxUses: number } }) => answer) as never;
  }

  it("uses an email on their own page without asking Claude", async () => {
    const ask = claude({ email: "x@y.com", source: "https://y.com" });
    const found = await findEmail(ws, person, { fetchHtml: pages({ "https://thaishop.com": `<a href="mailto:hello@thaishop.com">Email</a>` }), ask });
    expect(found).toEqual({ email: "hello@thaishop.com", source: "https://thaishop.com" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps the email Claude found when the page it names shows it", async () => {
    const ask = vi.fn(async () => ({ email: "Owner@ThaiShop.com", source: "https://thaishop.com/contact" }));
    const found = await findEmail(ws, person, {
      fetchHtml: pages({ "https://thaishop.com": long, "https://thaishop.com/contact": `${long}<p>owner@thaishop.com</p>` }),
      ask: ask as never,
    });
    expect(found).toEqual({ email: "owner@thaishop.com", source: "https://thaishop.com/contact" });
    const call = (ask.mock.calls[0] as unknown as [{ prompt: string; webSearch: { maxUses: number } }])[0];
    expect(call.webSearch).toEqual({ maxUses: 5 });
    expect(call.prompt).toContain("Thai Shop");
    expect(call.prompt).toContain("https://thaishop.com");
  });

  it("drops an email the page Claude names does not show", async () => {
    const found = await findEmail(ws, person, {
      fetchHtml: pages({ "https://thaishop.com": long, "https://thaishop.com/contact": long }),
      ask: claude({ email: "info@thaishop.com", source: "https://thaishop.com/contact" }),
    });
    expect(found).toBeNull();
  });

  it("keeps the email when the page Claude names cannot be opened", async () => {
    const found = await findEmail(ws, person, {
      fetchHtml: pages({ "https://thaishop.com": long }),
      ask: claude({ email: "thaishop.th@gmail.com", source: "https://www.facebook.com/thaishop/about" }),
    });
    expect(found).toEqual({ email: "thaishop.th@gmail.com", source: "https://www.facebook.com/thaishop/about" });
  });

  it("drops the address of the site they sell on", async () => {
    const found = await findEmail(ws, person, { fetchHtml: pages({ "https://thaishop.com": long }), ask: claude({ email: "help@etsy.com", source: "https://etsy.com/help" }) });
    expect(found).toBeNull();
  });

  it("gives null when Claude finds nothing", async () => {
    const found = await findEmail(ws, person, { fetchHtml: pages({ "https://thaishop.com": long }), ask: claude({ email: "", source: "" }) });
    expect(found).toBeNull();
  });

  it("does not try to open pages that need a login", async () => {
    const fetchHtml = pages({});
    const ask = claude({ email: "", source: "" });
    await findEmail(ws, { ...person, link: "https://www.facebook.com/thaishop" }, { fetchHtml, ask });
    expect(fetchHtml).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe("searchMessage", () => {
  it("says what was found, what was not and what is still going", () => {
    expect(searchMessage({ found: 3, none: 2, failed: 0, left: 5 })).toBe(
      "Found 3 emails. Each one is in your Queue to approve. No public email for 2. Still looking for 5, Ignita keeps going in the background.",
    );
    expect(searchMessage({ found: 1, none: 0, failed: 0, left: 0 })).toBe("Found 1 email. It is in your Queue to approve.");
    expect(searchMessage({ found: 0, none: 4, failed: 0, left: 0 })).toBe("No public email for 4.");
    expect(searchMessage({ found: 0, none: 0, failed: 0, left: 0 })).toBe("Everyone in To send has been checked.");
  });
});
