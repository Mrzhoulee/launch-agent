import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { askStructured } from "../agent/claude";
import type { Db } from "../db";
import { prospects, type ProspectRow, type Workspace } from "../db/schema";
import { decode, fetchHtml as fetchPage, htmlToText, type Page } from "../page-reader";
import { getWorkspaceById } from "../store";
import { channelFor } from "./auto-find";
import { assertReadable, createProspect, normalizeLink, queueEmailTask, rewriteProspect, walledHost } from "./index";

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
    feature: "find_emails",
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

/** Work left in working this long was cut off, so another run may pick it up. */
const STALE_MS = 15 * 60_000;
/** People searched at the same time in one run. */
const AT_ONCE = 5;

export type SearchDeps = EmailDeps & { read?: (link: string) => Promise<Page> };
export type SearchResult = { found: number; none: number; failed: number; left: number };

function waitingFor(workspaceId: string, now: Date) {
  return and(
    eq(prospects.workspaceId, workspaceId),
    eq(prospects.stage, "draft"),
    or(eq(prospects.emailSearch, "queued"), and(eq(prospects.emailSearch, "working"), lt(prospects.emailSearchAt, new Date(now.getTime() - STALE_MS)))),
  );
}

async function leftFor(db: Db, workspaceId: string): Promise<number> {
  const rows = await db
    .select({ id: prospects.id })
    .from(prospects)
    .where(and(eq(prospects.workspaceId, workspaceId), eq(prospects.stage, "draft"), inArray(prospects.emailSearch, ["queued", "working"])));
  return rows.length;
}

/** Queues every To send person still to check: no email yet, or an email draft with no Queue item. Returns how many wait. */
export async function queueEmailSearch(db: Db, workspaceId: string, now = new Date()): Promise<number> {
  await db
    .update(prospects)
    .set({ emailSearch: "queued", emailSearchAt: now })
    .where(
      and(
        eq(prospects.workspaceId, workspaceId),
        eq(prospects.stage, "draft"),
        isNull(prospects.emailSearch),
        or(eq(prospects.email, ""), eq(prospects.channel, "email")),
      ),
    );
  return leftFor(db, workspaceId);
}

/** Takes one person for this run. Undefined when another run has them or they are done. */
async function claim(db: Db, workspaceId: string, id: string, now: Date): Promise<ProspectRow | undefined> {
  const [p] = await db
    .update(prospects)
    .set({ emailSearch: "working", emailSearchAt: now })
    .where(and(eq(prospects.id, id), waitingFor(workspaceId, now)))
    .returning();
  return p;
}

async function searchOne(db: Db, workspace: Workspace, p: ProspectRow, deps: SearchDeps): Promise<"found" | "none" | "failed"> {
  const now = new Date();
  try {
    let row = p;
    let source = "";
    if (!row.email) {
      const found = await findEmail(workspace, row, deps);
      if (!found) {
        await db.update(prospects).set({ emailSearch: "none", emailSearchAt: now }).where(eq(prospects.id, row.id));
        return "none";
      }
      source = found.source;
      const notes = [row.notes.trim(), `Email found on ${found.source}.`].filter(Boolean).join("\n").slice(0, 2000);
      await db.update(prospects).set({ email: found.email, notes, updatedAt: now }).where(eq(prospects.id, row.id));
      row = { ...row, email: found.email, notes };
    }
    if (row.channel !== "email" || !row.subject.trim()) {
      await rewriteProspect(db, workspace, { ...row, channel: "email" }, { ask: deps.ask, read: deps.read, now });
      [row] = (await db.update(prospects).set({ channel: "email", updatedAt: now }).where(eq(prospects.id, row.id)).returning()) as [ProspectRow];
    }
    await queueEmailTask(db, workspace, row, source, now);
    await db.update(prospects).set({ emailSearch: "found", emailSearchAt: now }).where(eq(prospects.id, row.id));
    return "found";
  } catch (err) {
    console.error(`Email search failed for ${p.id}`, err);
    await db.update(prospects).set({ emailSearch: "queued", emailSearchAt: now }).where(eq(prospects.id, p.id));
    return "failed";
  }
}

/** Searches queued people, five at a time, starting no one new after the deadline. */
export async function runEmailSearch(db: Db, workspace: Workspace, opts: { deadline: number; deps?: SearchDeps }): Promise<SearchResult> {
  const ids = (
    await db.select({ id: prospects.id }).from(prospects).where(waitingFor(workspace.id, new Date())).orderBy(prospects.createdAt).limit(200)
  ).map((r) => r.id);
  const tally = { found: 0, none: 0, failed: 0 };
  let next = 0;
  const worker = async () => {
    while (next < ids.length && Date.now() < opts.deadline) {
      const p = await claim(db, workspace.id, ids[next++]!, new Date());
      if (p) tally[await searchOne(db, workspace, p, opts.deps ?? {})]++;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return { ...tally, left: await leftFor(db, workspace.id) };
}

/** For the scheduler: finishes the searches people started, for every workspace that is not paused. */
export async function runQueuedEmailSearches(db: Db, deadline: number): Promise<SearchResult> {
  const total = { found: 0, none: 0, failed: 0, left: 0 };
  const rows = await db
    .selectDistinct({ workspaceId: prospects.workspaceId })
    .from(prospects)
    .where(and(eq(prospects.stage, "draft"), inArray(prospects.emailSearch, ["queued", "working"])));
  for (const { workspaceId } of rows) {
    if (Date.now() >= deadline) break;
    const workspace = await getWorkspaceById(db, workspaceId);
    if (!workspace || workspace.paused) continue;
    try {
      const r = await runEmailSearch(db, workspace, { deadline });
      total.found += r.found;
      total.none += r.none;
      total.failed += r.failed;
      total.left += r.left;
    } catch (err) {
      console.error(`Email searches failed for ${workspaceId}`, err);
    }
  }
  return total;
}

/** One plain line about a search run, for the person who pressed the button. */
export function searchMessage(r: SearchResult): string {
  const parts: string[] = [];
  if (r.found) parts.push(r.found === 1 ? "Found 1 email. It is in your Queue to approve." : `Found ${r.found} emails. Each one is in your Queue to approve.`);
  if (r.none) parts.push(`No public email for ${r.none}.`);
  if (r.left) parts.push(`Still looking for ${r.left}, Ignita keeps going in the background.`);
  return parts.join(" ") || "Everyone in To send has been checked.";
}

export type PersonInput = { launchId: string; name: string; email: string; link: string; notes: string };

/**
 * Adds someone in one step. Their email is the one given, or one Ignita finds on their page or with a search.
 * Claude writes the message for the way they will be reached, and an email goes straight to the Queue.
 * With no email anywhere, they are reached by DM on the site their link points to.
 */
export async function addPerson(db: Db, workspace: Workspace, input: PersonInput, deps: SearchDeps & { now?: Date } = {}): Promise<{ prospect: ProspectRow; queued: boolean }> {
  const now = deps.now ?? new Date();
  const link = normalizeLink(input.link);
  let notes = input.notes.trim().slice(0, 4000);
  assertReadable(link, notes);

  let email = input.email.trim().toLowerCase();
  let source = "";
  if (!email) {
    // A failed search is no reason to lose the person: they are added for a DM instead.
    const found = await findEmail(workspace, { name: input.name.trim(), link, notes }, deps).catch(() => null);
    if (found) {
      email = found.email;
      source = found.source;
      notes = [notes, `Email found on ${found.source}.`].filter(Boolean).join("\n").slice(0, 4000);
    }
  }
  const channel = email ? "email" : channelFor({ name: "", link, where: "", why: "", email: "" });
  const created = await createProspect(db, workspace, { launchId: input.launchId, name: input.name, email, link, channel, notes }, { ask: deps.ask, read: deps.read, now });
  const queued = channel === "email" ? await queueEmailTask(db, workspace, created, source, now) : false;
  const [prospect] = await db
    .update(prospects)
    .set({ emailSearch: email ? "found" : "none", emailSearchAt: now })
    .where(eq(prospects.id, created.id))
    .returning();
  return { prospect: prospect!, queued };
}
