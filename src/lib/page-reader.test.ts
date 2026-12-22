import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => [{ address: host === "inside.test" ? "10.0.0.5" : "93.184.216.34" }],
}));

import { fetchHtml, readPage } from "./page-reader";

const HTML = `<html><head><title>Siam Shop</title></head><body><a href="mailto:hello@siam.shop">Email</a><p>Thai snacks shipped worldwide.</p></body></html>`;

afterEach(() => vi.unstubAllGlobals());

describe("fetchHtml", () => {
  it("returns the page's HTML as it was sent, with links intact", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } })));
    const page = await fetchHtml("https://siam.shop/contact");
    expect(page.url).toBe("https://siam.shop/contact");
    expect(page.html).toContain('href="mailto:hello@siam.shop"');
  });

  it("refuses private addresses, like readPage", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(fetchHtml("https://inside.test/")).rejects.toThrow(/not a public web page/);
  });

  it("leaves readPage reading text as before", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(HTML, { headers: { "content-type": "text/html" } })));
    const page = await readPage("https://siam.shop/");
    expect(page.title).toBe("Siam Shop");
    expect(page.text).toContain("Thai snacks shipped worldwide.");
  });
});
