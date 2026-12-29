import { and, desc, eq, gt, gte, inArray, isNotNull, lte, ne } from "drizzle-orm";
import { askStructured } from "../agent/claude";
import { toolAllowed } from "../billing/usage";
import type { Db } from "../db";
import { actions, contacts, inboxMessages, launches, prospects, tasks, type Action, type Launch, type ProspectRow, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { googleToken } from "../integrations/execute";
import { buildRawEmail, buildReplyEmail, canReadGmail, gmailGetMessage, gmailListInbox, gmailSend, gmailSendInThread, isEmail, type GoogleSecrets } from "../integrations/google";
import { readPage, type Page } from "../page-reader";
import { getConnection, readSecrets } from "../store";
import { SALES_CHANNELS, SALES_STAGES, type ActionResult, type EmailPayload, type ProspectKind, type SalesChannel, type SalesStage } from "../types";
import { daysBetween, localDate, localTime } from "../time";
import { polishText } from "../agent/polish";
import { cleanOutreach, strengthenOutreach, writeOutreach, type ProspectInput } from "./outreach";
import { normalizePitch, pitchProblem } from "./pitch";
import { replyChance } from "./score";

/**
 * Sales: the founder names someone to reach, Claude researches them and
 * writes a first message about them, and Ignita keeps the conversation going
 * with two follow ups until they reply. Follow ups by email wait in the Queue
 * when they are due. Nothing goes out without the founder.
 */

export class SalesError extends Error {}

/** Follow ups go out this many days after the first message. */
export const FOLLOW_UP_DAYS = [3, 7] as const;
/** Gmail flags accounts that suddenly send a lot of cold email, so Ignita stops here each day. */
export const DAILY_EMAIL_CAP = 20;

const DAY = 86_400_000;

type Deps = { read?: (link: string) => Promise<Page>; ask?: typeof askStructured; now?: Date };

/** Pages that need a login, so nothing useful can be read from outside. */
const WALLED = /(^|\.)(x\.com|twitter\.com|linkedin\.com|instagram\.com|facebook\.com|threads\.net|threads\.com|tiktok\.com)$/i;
/** Shopee and Lazada shops on any country site: a plain fetch gets an empty app shell or the site menus. */
const SHOP_APPS = /(^|\.)(shopee|lazada)\.(co\.|com\.)?[a-z]{2,3}$/i;

export function normalizeLink(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new SalesError("That link does not look right. Paste the full address of their site or profile.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new SalesError("Use a link that starts with https://");
  if (!url.hostname.includes(".")) throw new SalesError("That link does not look right. Paste the full address of their site or profile.");
  return url.toString().slice(0, 500);
}

export function walledHost(link: string): string | null {
  if (!link) return null;
  const host = new URL(link).hostname.replace(/^www\./, "");
  return WALLED.test(host) || SHOP_APPS.test(host) ? host : null;
}

/** Why Ignita cannot read pages on a host that walledHost returned. */
export function walledReason(host: string): string {
  return SHOP_APPS.test(host) ? "only load in a browser" : "need a login";
}

function placeholderIn(text: string): string | null {
  return text.match(/\[[^\]]{1,40}\]/)?.[0] ?? null;
}

async function onDoNotContact(db: Db, workspaceId: string, email: string): Promise<boolean> {
  if (!email) return false;
  const [row] = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.email, email), eq(contacts.doNotContact, true)))
    .limit(1);
  return Boolean(row);
}

async function launchFor(db: Db, workspaceId: string, launchId: string | null): Promise<Launch> {
  const [launch] = launchId
    ? await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspaceId))).limit(1)
    : [];
  if (!launch) throw new SalesError("The product for this one was deleted. Delete it and add them again.");
  return launch;
}

async function research(link: string, read: (link: string) => Promise<Page>): Promise<{ page: Page | null; problem: string | null }> {
  if (!link) return { page: null, problem: "no link was given." };
  const walled = walledHost(link);
  if (walled) return { page: null, problem: `${walled} pages ${walledReason(walled)}, so they cannot be read from outside.` };
  try {
    return { page: await read(link), problem: null };
  } catch (err) {
    return { page: null, problem: err instanceof Error ? err.message : String(err) };
  }
}

export type NewProspect = {
  launchId: string;
  name: string;
  email: string;
  link: string;
  channel: string;
  notes: string;
  kind?: ProspectKind;
  /** A creator's audience size, when it could be confirmed. */
  followers?: number | null;
  /** "skip" for a private person who posted: they are answered where they posted, so their email is not looked for. */
  emailSearch?: "skip";
};

/** Something to write about: a link Ignita can open, or a few lines from the founder. */
export function assertReadable(link: string, notes: string): void {
  if (!link && notes.length < 20) throw new SalesError("Paste their link or a few lines about them, so the message can be about them.");
  const walled = walledHost(link);
  if (walled && notes.length < 20) throw new SalesError(`${walled} pages ${walledReason(walled)}, so Ignita cannot read them. Paste their bio, a recent post or what their shop sells under What you know.`);
}

const GENERIC_TITLE = /^(home|homepage|home page|welcome|shop|store|official site|official website|index|main)$/i;

/** The brand in a page title like "Kanom Kiln, Thai desserts baked in Bangkok | Ignita": the first short part that is not "Home". */
export function brandFromTitle(title: string): string {
  const parts = title
    .split(/\s+[|·•–—-]\s+|,\s+|:\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.find((p) => !GENERIC_TITLE.test(p) && p.split(/\s+/).length <= 5 && p.length <= 60) ?? "";
}

/** Checks someone before they go into Sales: a real address, a real link, not opted out and not in Sales already. */
async function checkNew(db: Db, workspace: Workspace, input: NewProspect) {
  if (!(SALES_CHANNELS as readonly string[]).includes(input.channel)) throw new SalesError("Pick how you will reach them.");
  const channel = input.channel as SalesChannel;
  const name = input.name.trim().slice(0, 120);
  const email = input.email.trim().toLowerCase().slice(0, 254);
  const notes = input.notes.trim().slice(0, 4000);
  if (email && !isEmail(email)) throw new SalesError("That email address does not look right.");
  if (channel === "email" && !email) throw new SalesError("Add their email address, or pick X, LinkedIn or Other.");
  const link = normalizeLink(input.link);
  if (await onDoNotContact(db, workspace.id, email)) throw new SalesError(`${email} is on your do not contact list.`);
  if (email) {
    const [dupe] = await db
      .select({ id: prospects.id })
      .from(prospects)
      .where(and(eq(prospects.workspaceId, workspace.id), eq(prospects.email, email), ne(prospects.stage, "lost")))
      .limit(1);
    if (dupe) throw new SalesError(`${email} is already in Sales.`);
  }
  const launch = await launchFor(db, workspace.id, input.launchId);
  return { launch, name, email, link, channel, notes, kind: input.kind ?? ("buyer" as const), followers: input.followers ?? null };
}

export async function createProspect(db: Db, workspace: Workspace, input: NewProspect, deps: Deps = {}): Promise<ProspectRow> {
  const now = deps.now ?? new Date();
  assertReadable(normalizeLink(input.link), input.notes.trim());
  const { launch, name, email, link, channel, notes, kind, followers } = await checkNew(db, workspace, input);

  const prospect: ProspectInput = { name, email, link, channel, notes, kind, person: input.emailSearch === "skip" };
  const { page, problem } = await research(link, deps.read ?? readPage);
  const written = await writeOutreach({ workspaceId: workspace.id, workspace, launch, prospect, page, pageProblem: problem, pitch: launch.salesPitch }, deps.ask);

  const [row] = await db
    .insert(prospects)
    .values({
      id: newId("pro"),
      workspaceId: workspace.id,
      launchId: launch.id,
      // A business with no person's name goes by the name on its page, not its domain.
      name: name || written.firstName || brandFromTitle(page?.title ?? ""),
      email,
      link,
      channel,
      kind,
      followers,
      notes,
      research: written.research,
      subject: written.subject,
      message: written.message,
      followUps: written.followUps,
      fromPitch: written.fromPitch,
      stage: "draft",
      emailSearch: input.emailSearch ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return row!;
}

export type WrittenProspect = NewProspect & {
  fit: "strong" | "some" | "weak";
  fitReason: string;
  hook: string;
  subject: string;
  message: string;
  followUps: [string, string];
};

/** Puts someone in To send with a message that is already written, like one from Ask Claude. Nothing goes out until the founder sends it. */
export async function addWritten(db: Db, workspace: Workspace, input: WrittenProspect, now = new Date()): Promise<ProspectRow> {
  const { launch, name, email, link, channel, notes, kind, followers } = await checkNew(db, workspace, input);
  if (!input.message.trim()) throw new SalesError("The message is empty.");
  if (link) {
    const same = (l: string) => l.replace(/\/$/, "").toLowerCase();
    const links = await db.select({ link: prospects.link }).from(prospects).where(and(eq(prospects.workspaceId, workspace.id), ne(prospects.stage, "lost")));
    if (links.some((r) => same(r.link) === same(link))) throw new SalesError("Already in Sales.");
  }
  const written = cleanOutreach(
    { firstName: "", fit: input.fit, fitReason: input.fitReason, hook: input.hook, whyNow: "", subject: input.subject, message: input.message, followUp1: input.followUps[0], followUp2: input.followUps[1] },
    { channel, senderName: workspace.senderName, source: "Ask Claude" },
  );
  const [row] = await db
    .insert(prospects)
    .values({
      id: newId("pro"),
      workspaceId: workspace.id,
      launchId: launch.id,
      name,
      email,
      link,
      channel,
      kind,
      followers,
      notes,
      research: written.research,
      subject: written.subject,
      message: written.message,
      followUps: written.followUps,
      stage: "draft",
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return row!;
}

export async function getProspect(db: Db, workspaceId: string, id: string): Promise<ProspectRow> {
  const [row] = await db.select().from(prospects).where(and(eq(prospects.id, id), eq(prospects.workspaceId, workspaceId))).limit(1);
  if (!row) throw new SalesError("That person is no longer in Sales.");
  return row;
}

/** Reads their page again and writes a fresh first message. Only before it is sent. */
export async function rewriteProspect(db: Db, workspace: Workspace, p: ProspectRow, deps: Deps = {}): Promise<void> {
  if (p.stage !== "draft") throw new SalesError("This one was already sent.");
  const launch = await launchFor(db, workspace.id, p.launchId);
  const { page, problem } = await research(p.link, deps.read ?? readPage);
  const written = await writeOutreach(
    {
      workspaceId: workspace.id,
      workspace,
      launch,
      prospect: { name: p.name, email: p.email, link: p.link, channel: p.channel, notes: p.notes, kind: p.kind, person: p.emailSearch === "skip" },
      page,
      pageProblem: problem,
      pitch: launch.salesPitch,
    },
    deps.ask,
  );
  await db
    .update(prospects)
    .set({
      research: written.research,
      subject: written.subject,
      message: written.message,
      followUps: written.followUps,
      fromPitch: written.fromPitch,
      updatedAt: deps.now ?? new Date(),
    })
    .where(eq(prospects.id, p.id));  await syncQueuedEmail(db, p.id);
}

export function ownDomain(link: string): string | undefined {
  try {
    return link ? new URL(link).hostname.replace(/^www\./, "") : undefined;
  } catch {
    return undefined;
  }
}

/** Fixes the checks the message fails. Returns false when nothing needed fixing. */
export async function strengthenProspect(
  db: Db,
  workspace: Workspace,
  p: ProspectRow,
  draft: { subject: string; message: string },
  deps: Deps = {},
): Promise<boolean> {
  if (p.stage !== "draft") throw new SalesError("This one was already sent.");
  if (p.fromPitch) throw new SalesError("This one is your own pitch, so Claude won't rewrite it. Use Polish for small fixes.");
  const launch = await launchFor(db, workspace.id, p.launchId);
  const failing = replyChance({ channel: p.channel, subject: draft.subject, message: draft.message, hook: p.research.hook, ownDomain: ownDomain(launch.link) }).checks.filter(
    (c) => !c.ok,
  );
  if (failing.length === 0) return false;
  const fixed = await strengthenOutreach(
    { workspaceId: workspace.id, workspace, draft: { channel: p.channel, subject: draft.subject, message: draft.message, hook: p.research.hook }, failing, kind: p.kind, person: p.emailSearch === "skip" },
    deps.ask,
  );
  await db.update(prospects).set({ subject: fixed.subject, message: fixed.message, updatedAt: deps.now ?? new Date() }).where(eq(prospects.id, p.id));
  await syncQueuedEmail(db, p.id);
  return true;
}

export async function saveDraft(db: Db, p: ProspectRow, draft: { subject: string; message: string; followUps: string[] }, now = new Date()): Promise<void> {
  if (p.stage !== "draft" && p.stage !== "sent") throw new SalesError("This conversation is past the outreach stage.");
  const message = draft.message.trim();
  if (p.stage === "draft" && !message) throw new SalesError("The message is empty.");
  await db
    .update(prospects)
    .set({
      ...(p.stage === "draft" ? { subject: draft.subject.trim().slice(0, 120), message: message.slice(0, 4000) } : {}),
      followUps: [0, 1].map((i) => (draft.followUps[i] ?? p.followUps[i] ?? "").trim().slice(0, 2000)),
      updatedAt: now,
    })
    .where(eq(prospects.id, p.id));  await syncQueuedEmail(db, p.id);
}

/** Claude only fixes spacing, typos and punctuation in the message. The subject and every other word stay. */
export async function polishProspect(
  db: Db,
  workspace: Workspace,
  p: ProspectRow,
  draft: { subject: string; message: string },
  deps: Pick<Deps, "ask" | "now"> = {},
): Promise<boolean> {
  if (p.stage !== "draft") throw new SalesError("This one was already sent.");
  const { text, changed } = await polishText({ workspaceId: workspace.id, text: draft.message, ask: deps.ask });
  await db
    .update(prospects)
    .set({ subject: draft.subject.trim().slice(0, 120), message: text.slice(0, 4000), updatedAt: deps.now ?? new Date() })
    .where(eq(prospects.id, p.id));
  await syncQueuedEmail(db, p.id);
  return changed;
}

/** Saves the founder's own pitch for one product. An empty pitch switches it off. */
export async function savePitch(db: Db, workspaceId: string, launchId: string, pitch: string): Promise<string | null> {
  const problem = pitchProblem(pitch);
  if (problem) throw new SalesError(problem);
  const clean = normalizePitch(pitch) || null;
  const res = await db
    .update(launches)
    .set({ salesPitch: clean })
    .where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspaceId)))
    .returning({ id: launches.id });
  if (!res.length) throw new SalesError("Pick one of your products first.");
  return clean;
}

// Follow ups

export function followUpDue(p: Pick<ProspectRow, "stage" | "nextFollowUpAt" | "followUpsSent">, now = new Date()): boolean {
  return p.stage === "sent" && p.followUpsSent < FOLLOW_UP_DAYS.length && p.nextFollowUpAt != null && p.nextFollowUpAt.getTime() <= now.getTime();
}

function firstSent(now: Date) {
  return { stage: "sent" as const, sentAt: now, lastSentAt: now, followUpsSent: 0, nextFollowUpAt: new Date(now.getTime() + FOLLOW_UP_DAYS[0] * DAY), updatedAt: now };
}

function afterFollowUp(p: Pick<ProspectRow, "sentAt" | "followUpsSent">, now: Date) {
  const sent = p.followUpsSent + 1;
  const base = p.sentAt ?? now;
  const next =
    sent < FOLLOW_UP_DAYS.length ? new Date(Math.max(base.getTime() + FOLLOW_UP_DAYS[sent]! * DAY, now.getTime() + 3 * DAY)) : null;
  return { followUpsSent: sent, nextFollowUpAt: next, lastSentAt: now, updatedAt: now };
}

/** Takes a person's waiting email out of the Queue once it should no longer go out from there. */
async function closeQueued(db: Db, prospectId: string, status: "executed" | "rejected", note: string, now: Date): Promise<void> {
  await db
    .update(actions)
    .set({ status, result: { note }, ...(status === "executed" ? { executedAt: now } : { decidedAt: now }) })
    .where(and(eq(actions.prospectId, prospectId), inArray(actions.status, ["pending", "approved"])));
}

/** The founder sent the first message themselves, as a DM or from their own email. */
export async function markSent(db: Db, p: ProspectRow, now = new Date()): Promise<void> {
  if (p.stage !== "draft") throw new SalesError("This one was already sent.");
  await db.update(prospects).set(firstSent(now)).where(eq(prospects.id, p.id));
}

/** The founder sent the next follow up themselves. */
export async function markFollowUpSent(db: Db, p: ProspectRow, text: string, now = new Date()): Promise<void> {
  if (p.stage !== "sent") throw new SalesError("Follow ups go out only while you wait for a reply.");
  if (p.followUpsSent >= FOLLOW_UP_DAYS.length) throw new SalesError("Both follow ups already went out.");
  const followUps = [...p.followUps];
  followUps[p.followUpsSent] = text.trim().slice(0, 2000) || followUps[p.followUpsSent] || "";
  await db.update(prospects).set({ ...afterFollowUp(p, now), followUps }).where(eq(prospects.id, p.id));
  await closeQueued(db, p.id, "executed", "Sent from Sales.", now);
}

const CLOSED: SalesStage[] = ["replied", "call", "won", "lost"];

export async function setStage(db: Db, p: ProspectRow, stage: SalesStage | "reopen", now = new Date()): Promise<void> {
  if (stage === "reopen") {
    await db
      .update(prospects)
      .set({ stage: p.sentAt ? "sent" : "draft", nextFollowUpAt: null, updatedAt: now })
      .where(eq(prospects.id, p.id));
    return;
  }
  if (!CLOSED.includes(stage)) throw new SalesError("Pick where the conversation stands.");
  if (p.stage === "draft" && stage !== "lost") throw new SalesError("Send the first message before moving them on.");
  const replied = stage === "replied" || stage === "call" || stage === "won";
  await db
    .update(prospects)
    .set({ stage, nextFollowUpAt: null, ...(replied && !p.repliedAt ? { repliedAt: now } : {}), updatedAt: now })
    .where(eq(prospects.id, p.id));
  await closeQueued(db, p.id, "rejected", replied ? "They replied, so this was not sent." : "They were moved to Closed, so this was not sent.", now);
}

export async function deleteProspect(db: Db, workspaceId: string, id: string): Promise<void> {
  await db.delete(prospects).where(and(eq(prospects.id, id), eq(prospects.workspaceId, workspaceId)));
}

// Replies

/** Marks people as replied when a message from their address reached the Inbox after they were contacted. */
export async function syncProspectReplies(db: Db, workspaceId: string, now = new Date()): Promise<number> {
  const open = await db
    .select()
    .from(prospects)
    .where(and(eq(prospects.workspaceId, workspaceId), eq(prospects.stage, "sent"), ne(prospects.email, "")));
  if (open.length === 0) return 0;
  const emails = [...new Set(open.map((p) => p.email))];
  const msgs = await db
    .select({ from: inboxMessages.fromAddress, at: inboxMessages.receivedAt })
    .from(inboxMessages)
    .where(and(eq(inboxMessages.workspaceId, workspaceId), inArray(inboxMessages.fromAddress, emails)));
  let marked = 0;
  for (const p of open) {
    const reply = msgs
      .filter((m) => m.from.toLowerCase() === p.email && p.sentAt && m.at.getTime() > p.sentAt.getTime())
      .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
    if (!reply) continue;
    await db.update(prospects).set({ stage: "replied", repliedAt: reply.at, nextFollowUpAt: null, updatedAt: now }).where(eq(prospects.id, p.id));
    await closeQueued(db, p.id, "rejected", "They replied, so this was not sent.", now);
    marked++;
  }
  return marked;
}

// Sending through Gmail

export async function gmailReady(db: Db, workspace: Workspace): Promise<boolean> {
  if (!toolAllowed(workspace, "gmail")) return false;
  const connection = await getConnection(db, workspace.id, "gmail");
  return Boolean(connection?.connectedAt);
}

async function gmailFor(db: Db, workspace: Workspace): Promise<{ token: string; canRead: boolean }> {
  const connection = toolAllowed(workspace, "gmail") ? await getConnection(db, workspace.id, "gmail") : undefined;
  if (!connection?.connectedAt) throw new SalesError("Connect Gmail on the Tools page to send from Ignita. Or copy the message and send it yourself.");
  const secrets = readSecrets<GoogleSecrets>(connection);
  if (!secrets) throw new SalesError("Reconnect Gmail on the Tools page.");
  return { token: await googleToken(db, connection, secrets), canRead: canReadGmail(secrets) };
}

/** Prospects emailed through Ignita in the last 24 hours. */
export async function emailsSentLastDay(db: Db, workspaceId: string, now = new Date()): Promise<number> {
  const rows = await db
    .select({ id: prospects.id })
    .from(prospects)
    .where(and(eq(prospects.workspaceId, workspaceId), isNotNull(prospects.gmailThreadId), gte(prospects.lastSentAt, new Date(now.getTime() - DAY))));
  return rows.length;
}

async function guardEmail(db: Db, workspace: Workspace, p: ProspectRow, text: string, now: Date): Promise<void> {
  if (workspace.paused) throw new SalesError("Ignita is paused in Settings, so nothing was sent.");
  if (!p.email) throw new SalesError("Add their email address first.");
  if (await onDoNotContact(db, workspace.id, p.email)) throw new SalesError(`${p.email} is on your do not contact list, so nothing was sent.`);
  const gap = placeholderIn(text);
  if (gap) throw new SalesError(`Replace ${gap} before sending. Your name for emails is in Settings.`);
  if ((await emailsSentLastDay(db, workspace.id, now)) >= DAILY_EMAIL_CAP) {
    throw new SalesError(`Ignita sends at most ${DAILY_EMAIL_CAP} sales emails a day, so Gmail keeps your mail out of spam. Send the rest tomorrow.`);
  }
}

export async function sendFirstEmail(db: Db, workspace: Workspace, p: ProspectRow, now = new Date()): Promise<void> {
  if (p.stage !== "draft") throw new SalesError("This one was already sent.");
  if (p.channel !== "email") throw new SalesError("This one is a direct message. Copy it, send it, then press I sent it.");
  if (!p.message.trim() || !p.subject.trim()) throw new SalesError("Add a subject and a message first.");
  await guardEmail(db, workspace, p, `${p.subject}\n${p.message}`, now);
  const { token, canRead } = await gmailFor(db, workspace);
  const sent = (await gmailSend(token, buildRawEmail({ to: p.email, toName: p.name, subject: p.subject, body: p.message }))) as { id: string; threadId?: string };
  let messageId: string | null = null;
  if (canRead) messageId = (await gmailGetMessage(token, sent.id).catch(() => null))?.messageId || null;
  await db
    .update(prospects)
    .set({ ...firstSent(now), gmailThreadId: sent.threadId ?? sent.id, gmailMessageId: messageId })
    .where(eq(prospects.id, p.id));
  // It went out from Sales, so the Queue no longer offers to send it.
  await db
    .update(actions)
    .set({ status: "executed", executedAt: now, result: { note: "Sent from Sales." } })
    .where(and(eq(actions.prospectId, p.id), eq(actions.status, "pending")));
}

function emailPayload(p: Pick<ProspectRow, "email" | "name" | "subject" | "message">): EmailPayload {
  return { kind: "email", to: p.email, toName: p.name, subject: p.subject, body: p.message };
}

/**
 * Adds the task "Email <name>" and its Queue item for a Sales person with an email draft.
 * It always waits for approval. False when the person cannot be queued or already is.
 */
export async function queueEmailTask(db: Db, workspace: Workspace, p: ProspectRow, source: string, now = new Date()): Promise<boolean> {
  if (!p.launchId || p.stage !== "draft" || p.channel !== "email" || !p.email || !p.subject.trim() || !p.message.trim()) return false;
  const [open] = await db
    .select({ id: actions.id })
    .from(actions)
    .where(and(eq(actions.prospectId, p.id), inArray(actions.status, ["pending", "approved", "executing"])))
    .limit(1);
  if (open) return false;
  const [launch] = await db
    .select({ launchDate: launches.launchDate })
    .from(launches)
    .where(and(eq(launches.id, p.launchId), eq(launches.workspaceId, workspace.id)))
    .limit(1);
  if (!launch) return false;
  await insertSalesEmail(
    db,
    workspace,
    { prospectId: p.id, launchId: p.launchId, launchDate: launch.launchDate },
    {
      title: `Email ${p.name}`,
      brief: [`Sales email to ${p.name} at ${p.email}.`, source ? `Email found on ${source}.` : ""].filter(Boolean).join(" "),
      payload: emailPayload(p),
    },
    now,
  );
  return true;
}

/** One task and its Queue item for a Sales email. It always waits for approval. */
async function insertSalesEmail(
  db: Db,
  workspace: Workspace,
  about: { prospectId: string; launchId: string; launchDate: string },
  email: { title: string; brief: string; payload: EmailPayload },
  now: Date,
): Promise<void> {
  const today = localDate(now, workspace.timezone);
  const taskId = newId("tsk");
  await db.insert(tasks).values({
    id: taskId,
    launchId: about.launchId,
    offsetDays: daysBetween(about.launchDate, today),
    dueDate: today,
    dueTime: localTime(now, workspace.timezone),
    channel: "gmail",
    kind: "email",
    title: email.title.slice(0, 120),
    brief: email.brief.slice(0, 1000),
    status: "drafted",
    createdAt: now,
  });
  await db.insert(actions).values({
    id: newId("acn"),
    workspaceId: workspace.id,
    launchId: about.launchId,
    taskId,
    prospectId: about.prospectId,
    integrationId: "gmail",
    kind: "email",
    payload: email.payload,
    status: "pending",
    scheduledFor: now,
    createdAt: now,
  });
}

/**
 * Puts every follow up that is due in the Queue, for people first emailed through Ignita.
 * Each one waits for approval and is offered once: a denied follow up is not queued again.
 * DMs stay in Sales, because Ignita cannot send those.
 */
export async function queueDueFollowUps(db: Db, workspace: Workspace, now = new Date()): Promise<number> {
  if (workspace.paused || !(await gmailReady(db, workspace))) return 0;
  // Anyone who wrote back leaves the list first.
  await syncProspectReplies(db, workspace.id, now);
  const due = await db
    .select({ p: prospects, launchDate: launches.launchDate })
    .from(prospects)
    .innerJoin(launches, eq(prospects.launchId, launches.id))
    .where(
      and(
        eq(prospects.workspaceId, workspace.id),
        eq(prospects.stage, "sent"),
        eq(prospects.channel, "email"),
        ne(prospects.email, ""),
        isNotNull(prospects.gmailThreadId),
        lte(prospects.nextFollowUpAt, now),
        eq(launches.status, "active"),
      ),
    );
  let queued = 0;
  for (const { p, launchDate } of due) {
    const body = p.followUps[p.followUpsSent]?.trim();
    if (!followUpDue(p, now) || !body || !p.launchId || !p.lastSentAt) continue;
    const [offered] = await db
      .select({ id: actions.id })
      .from(actions)
      .where(and(eq(actions.prospectId, p.id), gt(actions.createdAt, p.lastSentAt)))
      .limit(1);
    if (offered || (await onDoNotContact(db, workspace.id, p.email))) continue;
    const n = p.followUpsSent + 1;
    const subject = /^re:/i.test(p.subject) ? p.subject : `Re: ${p.subject}`;
    await insertSalesEmail(
      db,
      workspace,
      { prospectId: p.id, launchId: p.launchId, launchDate },
      {
        title: `Follow up ${n} to ${p.name}`,
        brief: `Follow up ${n} of ${FOLLOW_UP_DAYS.length} to ${p.name} at ${p.email}. No reply yet. It goes out in the same email thread.`,
        payload: { kind: "email", to: p.email, toName: p.name, subject, body },
      },
      now,
    );
    queued++;
  }
  return queued;
}

/** Keeps a waiting Queue item in step with the person's draft in Sales. */
export async function syncQueuedEmail(db: Db, prospectId: string): Promise<void> {
  const [p] = await db.select().from(prospects).where(eq(prospects.id, prospectId)).limit(1);
  if (!p || p.stage !== "draft") return;
  await db
    .update(actions)
    .set({ payload: emailPayload(p) })
    .where(and(eq(actions.prospectId, prospectId), eq(actions.status, "pending")));
}

/** Sends an approved Queue item through Sales, with the words that were approved, so follow ups and reply tracking work. */
export async function sendQueuedEmail(db: Db, workspace: Workspace, action: Action, now = new Date()): Promise<ActionResult> {
  if (action.payload.kind !== "email" || !action.prospectId) throw new SalesError("This Queue item is not a Sales email.");
  const [p] = await db
    .select()
    .from(prospects)
    .where(and(eq(prospects.id, action.prospectId), eq(prospects.workspaceId, workspace.id)))
    .limit(1);
  if (!p) throw new SalesError("This person is no longer in Sales, so nothing was sent.");
  // Queued after the last email went out, so it is the next follow up.
  if (p.stage !== "draft" && p.lastSentAt && action.createdAt > p.lastSentAt) {
    if ((await sendFollowUpEmail(db, workspace, p, action.payload.body, now)) === "replied") {
      throw new SalesError("They already replied, so nothing was sent. They moved to Talking in Sales.");
    }
    return gmailResult(p.gmailThreadId);
  }
  if (p.stage !== "draft") throw new SalesError("This one was already sent.");
  const words = { subject: action.payload.subject.trim().slice(0, 120), message: action.payload.body.trim().slice(0, 4000) };
  await db.update(prospects).set({ ...words, updatedAt: now }).where(eq(prospects.id, p.id));
  await sendFirstEmail(db, workspace, { ...p, ...words }, now);
  const [after] = await db.select({ thread: prospects.gmailThreadId }).from(prospects).where(eq(prospects.id, p.id)).limit(1);
  return gmailResult(after?.thread);
}

function gmailResult(thread: string | null | undefined): ActionResult {
  return thread ? { externalId: thread, url: `https://mail.google.com/mail/u/0/#all/${thread}` } : {};
}

export async function sendFollowUpEmail(db: Db, workspace: Workspace, p: ProspectRow, text: string, now = new Date()): Promise<"sent" | "replied"> {
  if (p.stage !== "sent") throw new SalesError("Follow ups go out only while you wait for a reply.");
  if (p.followUpsSent >= FOLLOW_UP_DAYS.length) throw new SalesError("Both follow ups already went out.");
  const body = text.trim();
  if (!body) throw new SalesError("The follow up is empty.");
  await guardEmail(db, workspace, p, body, now);
  const { token, canRead } = await gmailFor(db, workspace);
  // Never follow up on someone who already answered.
  if (canRead && p.sentAt) {
    const answered = await gmailListInbox(token, `from:${p.email} after:${Math.floor(p.sentAt.getTime() / 1000)}`, 1);
    if (answered.length) {
      await db.update(prospects).set({ stage: "replied", repliedAt: now, nextFollowUpAt: null, updatedAt: now }).where(eq(prospects.id, p.id));
      return "replied";
    }
  }
  const raw = p.gmailMessageId
    ? buildReplyEmail({ to: p.email, toName: p.name, subject: p.subject, body, inReplyTo: p.gmailMessageId, references: "" })
    : buildRawEmail({ to: p.email, toName: p.name, subject: p.subject, body });
  const sent = (p.gmailThreadId ? await gmailSendInThread(token, raw, p.gmailThreadId) : await gmailSend(token, raw)) as { id: string; threadId?: string };
  const followUps = [...p.followUps];
  followUps[p.followUpsSent] = body.slice(0, 2000);
  await db
    .update(prospects)
    .set({ ...afterFollowUp(p, now), followUps, gmailThreadId: p.gmailThreadId ?? sent.threadId ?? sent.id })
    .where(eq(prospects.id, p.id));
  await closeQueued(db, p.id, "executed", "Sent from Sales.", now);
  return "sent";
}

// Numbers for the page and the nav

export type SalesStats = {
  drafts: number;
  contacted: number;
  replied: number;
  calls: number;
  customers: number;
  replyRate: number | null;
  due: number;
  byStage: Record<SalesStage, number>;
};

/** They were written to and answered, wherever the conversation went after that. */
export function gotReply(p: Pick<ProspectRow, "sentAt" | "repliedAt" | "stage">): boolean {
  return Boolean(p.sentAt && (p.repliedAt || p.stage === "replied" || p.stage === "call" || p.stage === "won"));
}

export async function salesStats(db: Db, workspaceId: string, now = new Date()): Promise<SalesStats> {
  const rows = await db
    .select({ stage: prospects.stage, kind: prospects.kind, sentAt: prospects.sentAt, repliedAt: prospects.repliedAt, nextFollowUpAt: prospects.nextFollowUpAt, followUpsSent: prospects.followUpsSent })
    .from(prospects)
    .where(eq(prospects.workspaceId, workspaceId));
  const contacted = rows.filter((r) => r.sentAt).length;
  const replied = rows.filter(gotReply).length;
  return {
    drafts: rows.filter((r) => r.stage === "draft").length,
    contacted,
    replied,
    calls: rows.filter((r) => r.stage === "call").length,
    customers: rows.filter((r) => r.stage === "won" && r.kind !== "creator").length,
    replyRate: contacted ? Math.round((replied / contacted) * 100) : null,
    due: rows.filter((r) => followUpDue(r, now)).length,
    byStage: Object.fromEntries(SALES_STAGES.map((st) => [st, rows.filter((r) => r.stage === st).length])) as Record<SalesStage, number>,
  };
}

export async function followUpsDue(db: Db, workspaceId: string, now = new Date()): Promise<number> {
  const rows = await db
    .select({ id: prospects.id })
    .from(prospects)
    .where(and(eq(prospects.workspaceId, workspaceId), eq(prospects.stage, "sent"), lte(prospects.nextFollowUpAt, now)));
  return rows.length;
}

export async function listProspects(db: Db, workspaceId: string, stages: SalesStage[]): Promise<ProspectRow[]> {
  return db
    .select()
    .from(prospects)
    .where(and(eq(prospects.workspaceId, workspaceId), inArray(prospects.stage, stages)))
    .orderBy(desc(prospects.updatedAt))
    .limit(200);
}
