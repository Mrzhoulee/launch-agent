import { z } from "zod";
import { askStructured } from "../agent/claude";
import { decode, fetchHtml as fetchPage, htmlToText } from "../page-reader";
import { walledHost } from "./index";

/** Finds email addresses for Sales people, from their own pages first and then with Claude web search. */

const EMAIL_IN_TEXT = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi;
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/;

/** An address as Cloudflare hides it: the first byte is the key for the rest. */
function cloudflareEmail(hex: string): string {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

function clean(raw: string): string | null {
  const email = raw.trim().toLowerCase().replace(/^\.+/, "");
  return EMAIL.test(email) ? email : null;
}

/** Every email address a page shows: mailto links, Cloudflare hidden ones, then the text, in that order and once each. */
export function emailsOnPage(html: string): string[] {
  const found: string[] = [];
  const add = (raw: string) => {
    const email = clean(raw);
    if (email && !found.includes(email)) found.push(email);
  };
  for (const m of html.matchAll(/mailto:([^"'?>\s]+)/gi)) {
    try {
      add(decodeURIComponent(m[1]!));
    } catch {
      add(m[1]!);
    }
  }
  for (const m of html.matchAll(/(?:data-cfemail=["']|email-protection#)([0-9a-f]{4,})/gi)) add(cloudflareEmail(m[1]!));
  const text = decode(html)
    .replace(/\s*[[({]\s*at\s*[\])}]\s*/gi, "@")
    .replace(/\s*[[({]\s*dot\s*[\])}]\s*/gi, ".");
  for (const m of text.matchAll(EMAIL_IN_TEXT)) add(m[0]);
  return found;
}

const FILE = /\.(png|jpe?g|gif|webp|svg|ico|css|js)$/i;
const NOBODY = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|abuse)$/i;
const PLACEHOLDER = /(^|\.)(example\.(com|org|net)|domain\.com|yourdomain\.com|yoursite\.com|email\.com|test\.com|sentry\.io|wixpress\.com)$/i;
/** Addresses of the sites people sell or post on, never the person's own. */
const PLATFORM =
  /(^|\.)(ebay|etsy|shopify|myshopify|shopee|lazada|tiktok|facebook|fb|instagram|linkedin|twitter|x|amazon|google|apple|microsoft|wix|squarespace|godaddy|cloudflare|wordpress|github|youtube|pinterest|line|reddit|medium)\.[a-z.]+$/i;

/** True for an address that could belong to the person or business. */
export function usableEmail(email: string): boolean {
  const [local = "", domain = ""] = email.split("@");
  return EMAIL.test(email) && !FILE.test(email) && !NOBODY.test(local) && !PLACEHOLDER.test(domain) && !PLATFORM.test(domain);
}

function siteOf(link: string): string | null {
  try {
    return new URL(link).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

/** The best address for the person: one on their own site first, then any usable one. */
export function pickEmail(emails: string[], link: string): string | null {
  const usable = emails.filter(usableEmail);
  const site = siteOf(link);
  const own = site ? usable.find((e) => {
    const domain = e.split("@")[1]!;
    return domain === site || domain.endsWith(`.${site}`) || site.endsWith(`.${domain}`);
  }) : undefined;
  return own ?? usable[0] ?? null;
}

export type FoundEmail = { email: string; source: string };
export type EmailDeps = { fetchHtml?: typeof fetchPage; ask?: typeof askStructured };

const answerSchema = z.object({
  email: z.string().describe("The email address exactly as a page in your results shows it, or an empty string."),
  source: z.string().describe("The exact link of the page that shows that email, or an empty string."),
});

function isLink(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function canOpen(link: string): boolean {
  try {
    return isLink(link) && !walledHost(link);
  } catch {
    return false;
  }
}

/**
 * Their own page first. Then Claude searches the web and names the page that shows the email.
 * Ignita opens that page: an email the loaded page does not show is dropped. When the page
 * cannot be opened, or is too thin to judge, the email is kept so a person can check it.
 */
export async function findEmail(workspace: { id: string }, person: { name: string; link: string; notes: string }, deps: EmailDeps = {}): Promise<FoundEmail | null> {
  const fetchHtml = deps.fetchHtml ?? fetchPage;
  const ask = deps.ask ?? askStructured;
  if (canOpen(person.link)) {
    try {
      const email = pickEmail(emailsOnPage((await fetchHtml(person.link)).html), person.link);
      if (email) return { email, source: person.link };
    } catch {
      // Their page did not load. Search instead.
    }
  }

  const out = await ask({
    workspaceId: workspace.id,
    system: [
      "You find the public email address of one person or business, using web search.",
      "Look at their own website, its contact and about pages, their shop or profile pages and business listings.",
      "Give an email only when a page in your search results shows it, and give that page's exact link as source.",
      "Never guess or make up an address, like info@ their domain. If no page shows one, give empty strings.",
      "Never give an address of the site they sell or post on, like eBay, Etsy, Shopee, Lazada or Facebook.",
    ].join("\n"),
    prompt: [`Name: ${person.name}`, `Their page: ${person.link || "none"}`, `What we know: ${person.notes || "nothing more"}`].join("\n"),
    schema: answerSchema,
    maxTokens: 3000,
    webSearch: { maxUses: 5 },
  });
  const email = clean(out.email);
  const source = out.source.trim();
  if (!email || !usableEmail(email) || !isLink(source)) return null;

  let html: string;
  try {
    html = (await fetchHtml(source)).html;
  } catch {
    return { email, source };
  }
  if (emailsOnPage(html).includes(email) || htmlToText(html).length < 1000) return { email, source };
  return null;
}
