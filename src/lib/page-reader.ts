import { lookup } from "node:dns/promises";
import net from "node:net";

/**
 * Reads a public product page as plain text for Claude. Only public web
 * addresses are fetched: private, local and internal hosts are refused, every
 * redirect is checked again, and the download is capped.
 */

export class PageError extends Error {}

const MAX_BYTES = 1_500_000;
const MAX_TEXT = 20_000;
const MAX_REDIRECTS = 4;

function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fe80") || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("ff");
}

async function assertPublic(url: URL): Promise<void> {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new PageError("Use a link that starts with https://");
  if (url.username || url.password) throw new PageError("Use a link without a username or password in it.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new PageError("Use a normal web link without a port number.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new PageError("That link is not a public web page, so Claude cannot read it.");
  }
  const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new PageError("That site could not be found. Check the link.");
  if (addresses.some((a) => privateAddress(a.address))) throw new PageError("That link is not a public web page, so Claude cannot read it.");
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
    if (total >= maxBytes) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "...",
  mdash: ", ",
  ndash: " to ",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

export function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

function meta(html: string, name: string): string {
  const tag = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, "i"))?.[0];
  return tag ? decode(tag.match(/content=["']([^"']*)["']/i)?.[1] ?? "").trim() : "";
}

function extract(html: string): { title: string; description: string; text: string } {
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim() || meta(html, "og:title");
  const description = meta(html, "description") || meta(html, "og:description");
  const body = html
    .replace(/<(head|script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|br|header|footer)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const text = decode(body)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT);
  return { title: title.slice(0, 300), description: description.slice(0, 600), text };
}

export type Page = { url: string; title: string; description: string; text: string };

/** Downloads a public page's HTML as sent, with the same checks as readPage. */
export async function fetchHtml(link: string, maxBytes = MAX_BYTES): Promise<{ url: string; html: string }> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new PageError("That link does not look right. It should start with https://");
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(url);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; Ignita/1.0; reads product pages for launch planning; +https://www.ignita.dev)", accept: "text/html,application/xhtml+xml" },
      });
    } catch {
      throw new PageError("The page did not load in time. Check that it is live.");
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) throw new PageError("The page redirects without saying where.");
      url = new URL(next, url);
      continue;
    }
    if (!res.ok) throw new PageError(`The page answered with error ${res.status}. Check that it is public.`);
    if (!/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "")) throw new PageError("That link is not a web page.");
    return { url: url.toString(), html: await readCapped(res, maxBytes) };
  }
  throw new PageError("The link redirects too many times.");
}

export async function readPage(link: string): Promise<Page> {
  const { url, html } = await fetchHtml(link);
  return { url, ...extract(html) };
}

/** Plain text from a bit of HTML, like a comment or an embedded post. */
export function htmlToText(html: string): string {
  return decode(
    html
      .replace(/<(p|br)\b[^>]*>/gi, "\n")
      .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => (label.includes(".") ? label : `${label} (${href})`))
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}
