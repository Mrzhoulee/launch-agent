"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ClaudeBusyError, ClaudeUnavailableError } from "@/lib/agent/claude";
import { PolishError } from "@/lib/agent/polish";
import { requireWorkspace } from "@/lib/auth/session";
import { LimitError, lockedToolMessage, toolAllowed } from "@/lib/billing/usage";
import { claudeProblem, hasClaude } from "@/lib/config";
import type { Db } from "@/lib/db";
import { launches, prospects, type Launch, type Workspace } from "@/lib/db/schema";
import {
  createProspect,
  deleteProspect,
  getProspect,
  listProspects,
  markFollowUpSent,
  markSent,
  polishProspect,
  rewriteProspect,
  saveDraft,
  savePitch,
  SalesError,
  sendFirstEmail,
  sendFollowUpEmail,
  setStage,
  strengthenProspect,
  type NewProspect,
} from "@/lib/sales";
import { addFound, channelFor, findInPaste, findPeople, type FoundPerson } from "@/lib/sales/auto-find";
import { audienceLabel, findCreators } from "@/lib/sales/creators";
import { addPerson, queueEmailSearch, runEmailSearch, searchMessage, type PersonInput } from "@/lib/sales/emails";
import { suggestSearches } from "@/lib/sales/finder";
import { PASTE_MAX, PASTE_MIN } from "@/lib/sales/paste";
import { searchersFor, SOURCE_NAME, type SourceReport } from "@/lib/sales/sources";
import { isLooking, isWrongReason, withWho, withWrong, wrongLinks } from "@/lib/sales/target";
import { CATALOG } from "@/lib/integrations/catalog";
import { googleToken } from "@/lib/integrations/execute";
import { ToolError } from "@/lib/integrations/http";
import {
  airtableUpsert,
  hubspotUpsert,
  PEOPLE_TOOLS,
  peopleRows,
  sheetsCreate,
  sheetsWrite,
  type AirtableSecrets,
  type HubSpotSecrets,
  type PeopleTool,
  type SheetsSecrets,
} from "@/lib/integrations/people";
import { getConnection, logActivity, readSecrets, upsertConnection } from "@/lib/store";
import { SALES_STAGES } from "@/lib/types";
import type { Result } from "./types";

type Draft = { subject: string; message: string; followUps: string[] };

function refresh() {
  revalidatePath("/app", "layout");
}

function reason(err: unknown): string {
  if (err instanceof SalesError || err instanceof PolishError || err instanceof LimitError || err instanceof ClaudeUnavailableError || err instanceof ClaudeBusyError) {
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

function claudeOff(): string | null {
  return hasClaude() ? null : (claudeProblem() ?? "Claude is not switched on right now.");
}

async function own(id: string) {
  const session = await requireWorkspace();
  const p = await getProspect(session.db, session.workspace.id, id);
  return { ...session, p };
}

/** Adds someone in one step: finds their email, writes the message, and puts an email straight in the Queue. */
export async function addProspectAction(input: PersonInput): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const off = claudeOff();
    if (off) return { error: off };
    const { prospect: p, queued } = await addPerson(db, workspace, input);
    refresh();
    const who = p.name || hostOf(p.link) || "them";
    const where = queued
      ? `The email to ${p.email} is in your Queue to approve.`
      : p.email
        ? `The email to ${p.email} is ready below.`
        : `No public email found, so the message is ready to send as ${p.channel === "x" ? "an X DM" : p.channel === "linkedin" ? "a LinkedIn message" : "a DM"}.`;
    const weak = p.research.fit === "weak" ? " Claude thinks they are a weak fit, so read why first." : "";
    return { message: `Added ${who}. ${where}${weak}` };
  } catch (err) {
    return { error: reason(err) };
  }
}

function hostOf(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export async function rewriteProspectAction(id: string): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const off = claudeOff();
    if (off) return { error: off };
    await rewriteProspect(db, workspace, p);
    refresh();
    return { message: "Written again from their page and your notes." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function strengthenProspectAction(id: string, draft: { subject: string; message: string }): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const off = claudeOff();
    if (off) return { error: off };
    const changed = await strengthenProspect(db, workspace, p, draft);
    refresh();
    return { message: changed ? "Fixed the weak spots. Read it once more before sending." : "It already passes every check." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function saveProspectAction(id: string, draft: Draft): Promise<Result> {
  try {
    const { db, p } = await own(id);
    await saveDraft(db, p, draft);
    refresh();
    return { message: "Saved." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function sendProspectEmailAction(id: string, draft: Draft): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    await saveDraft(db, p, draft);
    await sendFirstEmail(db, workspace, await getProspect(db, workspace.id, id));
    refresh();
    return { message: "Sent from your Gmail. Follow up 1 is due in 3 days unless they reply first." };
  } catch (err) {
    refresh();
    return { error: reason(err) };
  }
}

export async function markProspectSentAction(id: string, draft: Draft): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    await saveDraft(db, p, draft);
    await markSent(db, await getProspect(db, workspace.id, id));
    refresh();
    return { message: "Marked as sent. Follow up 1 is due in 3 days unless they reply first." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function sendFollowUpAction(id: string, text: string): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const result = await sendFollowUpEmail(db, workspace, p, text);
    refresh();
    return { message: result === "replied" ? "They already replied, so nothing was sent. They moved to Talking." : "Follow up sent from your Gmail." };
  } catch (err) {
    refresh();
    return { error: reason(err) };
  }
}

export async function markFollowUpSentAction(id: string, text: string): Promise<Result> {
  try {
    const { db, p } = await own(id);
    await markFollowUpSent(db, p, text);
    refresh();
    return { message: "Marked as sent." };
  } catch (err) {
    return { error: reason(err) };
  }
}

const STAGE_MOVES = ["replied", "call", "won", "lost", "reopen"] as const;

export async function setProspectStageAction(id: string, stage: string): Promise<Result> {
  try {
    if (!(STAGE_MOVES as readonly string[]).includes(stage)) return { error: "Pick where the conversation stands." };
    const { db, p } = await own(id);
    await setStage(db, p, stage as (typeof STAGE_MOVES)[number]);
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function deleteProspectAction(id: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    await deleteProspect(db, workspace.id, id);
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function suggestSearchesAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const off = claudeOff();
    if (off) return { error: off };
    const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
    if (!launch) return { error: "Pick one of your products first." };
    const searches = await suggestSearches(workspace, launch);
    if (searches.length === 0) return { error: "Claude did not find good searches this time. Try again." };
    await db.update(launches).set({ salesSearches: searches }).where(eq(launches.id, launch.id));
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

async function ownLaunch(launchId: string) {
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
  return { db, workspace, launch: launch ?? null };
}

const NO_PRODUCT = "Pick one of your products first.";

/** Everyone already in Sales, and everyone the founder said is wrong for this product. */
async function knownLinks(db: Db, workspaceId: string, launch: Launch): Promise<string[]> {
  const rows = await db.select({ link: prospects.link }).from(prospects).where(eq(prospects.workspaceId, workspaceId));
  return [...rows.map((r) => r.link).filter(Boolean), ...wrongLinks(launch.salesTarget)];
}

/** Puts everyone found in Sales, clearest need on top, and looks for an email only for businesses. */
async function addPeople(db: Db, workspace: Workspace, launchId: string, found: FoundPerson[]) {
  // The list shows the newest first, so the clearest need gets the latest time.
  const started = Date.now();
  const rank = new Map(found.map((p, i) => [`${p.link} ${p.name}`, i]));
  const { added, failed } = await addFound(launchId, found, (input) => createProspect(db, workspace, input, { now: new Date(started - (rank.get(`${input.link} ${input.name}`) ?? 0)) }));
  const emails = found.some((p) => !p.person);
  // The scheduler finishes the email search if the page is closed.
  if (added && emails) await queueEmailSearch(db, workspace.id);
  return { added, failed, emails: Boolean(added && emails) };
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** What was really read, like: Read 84 posts on Bluesky and Facebook groups, and searched the web. Nobody on Quora. */
function readLine(reports: SourceReport[], webFailed: boolean): string {
  const names = (keep: (r: SourceReport) => boolean) => list(reports.filter(keep).map((r) => SOURCE_NAME[r.source]));
  const posts = reports.reduce((n, r) => n + r.read, 0);
  const nobody = names((r) => !r.failed && r.read === 0);
  const failed = names((r) => r.failed);
  const parts = [posts ? `read ${posts} ${posts === 1 ? "post" : "posts"} on ${names((r) => r.read > 0)}` : "", webFailed ? "" : "searched the web"].filter(Boolean).join(", and ");
  return [parts ? `${parts[0]!.toUpperCase()}${parts.slice(1)}.` : "", nobody ? `Nobody new on ${nobody}.` : "", failed ? `${failed} did not answer this time.` : ""].filter(Boolean).join(" ");
}

export type FindResult = Result & { emails?: boolean };

/** Saves who the founder is looking for, then finds people who need the product now. */
export async function findPeopleAction(launchId: string, target?: { looking: string; who: string }): Promise<FindResult> {
  try {
    const { db, workspace, launch } = await ownLaunch(launchId);
    const off = claudeOff();
    if (off) return { error: off };
    if (!launch) return { error: NO_PRODUCT };
    if (target && isLooking(target.looking)) {
      launch.salesTarget = withWho(launch.salesTarget, { looking: target.looking, who: target.who });
      await db.update(launches).set({ salesTarget: launch.salesTarget }).where(eq(launches.id, launch.id));
    }
    const [known, searchers] = await Promise.all([knownLinks(db, workspace.id, launch), searchersFor(db, workspace)]);
    const found = await findPeople(workspace, launch, known, { searchers });
    if (!launch.salesSearches?.length && found.searches.length) await db.update(launches).set({ salesSearches: found.searches }).where(eq(launches.id, launch.id));
    const read = readLine(found.reports, found.webFailed);
    if (found.people.length === 0) {
      refresh();
      return { error: `Nobody new clearly needs it today, so nobody was added. ${read} Say who a real user is in your own words, or open a search below and paste what you see.` };
    }
    const { added, failed, emails } = await addPeople(db, workspace, launch.id, found.people);
    refresh();
    if (added === 0) return { error: "Claude found people, but none could be added. Try again." };
    const unopened = found.people.filter((p) => p.unopened).length;
    return {
      emails,
      message: [
        `Added ${added} ${added === 1 ? "person" : "people"} to Sales with first messages written.`,
        read,
        failed ? `${failed} could not be added.` : "",
        emails ? "Finding emails next." : "Answer each one where they posted.",
        unopened ? `${unopened} ${unopened === 1 ? "is" : "are"} on a site Ignita cannot open, so read the post before you write.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    };
  } catch (err) {
    return { error: reason(err) };
  }
}

/** Finds the real people in text the founder copied from Facebook, Reddit, TikTok or any other site. */
export async function findInPasteAction(launchId: string, pasted: string): Promise<FindResult> {
  try {
    const { db, workspace, launch } = await ownLaunch(launchId);
    const off = claudeOff();
    if (off) return { error: off };
    if (!launch) return { error: NO_PRODUCT };
    const text = pasted.trim().slice(0, PASTE_MAX);
    if (text.length < PASTE_MIN) return { error: "Paste a few posts or comments first. Select the page, copy it, and paste it here." };
    const found = await findInPaste(workspace, launch, text, await knownLinks(db, workspace.id, launch));
    if (found.length === 0) return { error: "Nobody new in there clearly needs it. Try another group, or scroll further before you copy." };
    const { added, failed, emails } = await addPeople(db, workspace, launch.id, found);
    refresh();
    if (added === 0) return { error: "Claude found people, but none could be added. Try again." };
    return { emails, message: `Added ${added} ${added === 1 ? "person" : "people"} from what you pasted, with first messages written.${failed ? ` ${failed} could not be added.` : ""}` };
  } catch (err) {
    return { error: reason(err) };
  }
}

/** The founder says someone is not a real user. They leave Sales, never come back, and every next search learns from it. */
export async function wrongPersonAction(id: string, why: string): Promise<Result> {
  try {
    if (!isWrongReason(why)) return { error: "Pick what was wrong." };
    const { db, workspace, p } = await own(id);
    if (p.stage !== "draft") return { error: "You already wrote to them, so mark them Not now instead." };
    if (p.launchId) {
      const { launch } = await ownLaunch(p.launchId);
      if (launch) {
        const salesTarget = withWrong(launch.salesTarget, { link: p.link, about: p.research.fitReason || p.notes, reason: why });
        await db.update(launches).set({ salesTarget }).where(eq(launches.id, launch.id));
      }
    }
    await deleteProspect(db, workspace.id, id);
    refresh();
    return {};
  } catch (err) {
    return { error: reason(err) };
  }
}

/** Finds small creators to pay for a post, checks how big each audience is, and writes the first message to each. */
export async function findCreatorsAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const off = claudeOff();
    if (off) return { error: off };
    const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
    if (!launch) return { error: "Pick one of your products first." };
    const rows = await db.select({ link: prospects.link }).from(prospects).where(eq(prospects.workspaceId, workspace.id));
    const { creators, skipped } = await findCreators(workspace, launch, rows.map((r) => r.link).filter(Boolean));
    if (creators.length === 0) {
      return {
        error: skipped
          ? `Claude found ${skipped} ${skipped === 1 ? "creator" : "creators"}, but all of them were too small, too big or gone. Try again for new ones.`
          : "Claude did not find any new creators who fit this time. Try again later.",
      };
    }
    // The list shows the newest first, so the best creator gets the latest time.
    const started = Date.now();
    const rank = new Map(creators.map((c, i) => [c.link, i]));
    const { added, failed } = await addFound(launch.id, creators, (input) => {
      const i = rank.get(input.link) ?? 0;
      const c = creators[i]!;
      return createProspect(
        db,
        workspace,
        { ...input, kind: "creator", followers: c.followers, notes: `${input.notes} ${audienceLabel(c.followers, c.link)}.`, channel: channelFor(c) },
        { now: new Date(started - i) },
      );
    });
    refresh();
    if (added === 0) return { error: "Claude found creators, but none could be added. Try again." };
    const known = creators.filter((c) => c.followers != null).length;
    const unknown = creators.length - known;
    const sizes =
      unknown === 0
        ? "Every audience size is confirmed."
        : known === 0
          ? "No audience size could be confirmed, so check each one before you pay."
          : `${known} ${known === 1 ? "has" : "have"} a confirmed audience size, so check the other${unknown === 1 ? "" : "s"} before you pay.`;
    return {
      message: [
        `Added ${added} ${added === 1 ? "creator" : "creators"} to Sales with a first message for each.`,
        sizes,
        skipped ? `Skipped ${skipped} that ${skipped === 1 ? "was" : "were"} too small, too big or gone.` : "",
        failed ? `${failed} could not be added.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    };
  } catch (err) {
    return { error: reason(err) };
  }
}

/** Finds an email for everyone in To send. Each one found becomes an email waiting in the Queue. */
export async function findEmailsAction(): Promise<Result> {
  try {
    const started = Date.now();
    const { db, workspace } = await requireWorkspace();
    const off = claudeOff();
    if (off) return { error: off };
    const waiting = await queueEmailSearch(db, workspace.id);
    if (waiting === 0) return { message: "Everyone in To send has been checked." };
    // No new person starts after 160 seconds, so the press ends inside the 300 second limit.
    const result = await runEmailSearch(db, workspace, { deadline: started + 160_000 });
    refresh();
    return { message: searchMessage(result) };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function savePitchAction(launchId: string, pitch: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const saved = await savePitch(db, workspace.id, launchId, pitch);
    refresh();
    return { message: saved ? "Saved. New messages for this product start from your pitch." : "Pitch removed. Claude writes the whole first message again." };
  } catch (err) {
    return { error: reason(err) };
  }
}

export async function polishProspectAction(id: string, draft: { subject: string; message: string }): Promise<Result> {
  try {
    const { db, workspace, p } = await own(id);
    const off = claudeOff();
    if (off) return { error: off };
    const changed = await polishProspect(db, workspace, p, draft);
    refresh();
    return { message: changed ? "Polished. Your words stayed, only small fixes." : "Nothing to fix. It stays exactly as you wrote it." };
  } catch (err) {
    return { error: reason(err) };
  }
}

/** Airtable takes ten people a call, so a very long list would run out of time. */
const AIRTABLE_MAX = 1000;

/** Sends everyone in Sales to HubSpot, Airtable or Google Sheets. Sending again updates them there. */
export async function sendPeopleAction(tool: string): Promise<Result & { url?: string }> {
  if (!(PEOPLE_TOOLS as readonly string[]).includes(tool)) return { error: "Unknown tool." };
  const id = tool as PeopleTool;
  const name = CATALOG[id].name;
  try {
    const { db, workspace, user } = await requireWorkspace();
    if (!toolAllowed(workspace, id)) return { error: lockedToolMessage(id) };
    const connection = await getConnection(db, workspace.id, id);
    const secrets = readSecrets<Record<string, unknown>>(connection);
    if (!connection?.connectedAt || !secrets) return { error: `Connect ${name} on the Tools page first.` };
    const people = await listProspects(db, workspace.id, [...SALES_STAGES]);
    if (!people.length) return { error: "Nobody is in Sales yet. Add someone first." };
    const products = new Map(
      (await db.select({ id: launches.id, name: launches.name }).from(launches).where(eq(launches.workspaceId, workspace.id))).map((l) => [l.id, l.name]),
    );

    let count = people.length;
    let note = "";
    let url: string | undefined;
    if (id === "hubspot") {
      const r = await hubspotUpsert(secrets as HubSpotSecrets, people);
      if (!r.sent) return { error: r.problem ? `HubSpot did not take them: ${r.problem}` : "HubSpot needs an email for each person, and nobody in Sales has one yet." };
      count = r.sent;
      const skipped = [
        r.noEmail ? `${r.noEmail} ${r.noEmail === 1 ? "has" : "have"} no email yet` : "",
        r.failed ? `HubSpot refused ${r.failed}${r.problem ? ` (${r.problem})` : ""}` : "",
      ].filter(Boolean);
      note = skipped.length ? ` Not sent: ${skipped.join(", and ")}.` : "";
    } else if (id === "airtable") {
      const s = secrets as AirtableSecrets;
      const batch = people.slice(0, AIRTABLE_MAX);
      const r = await airtableUpsert(s, batch, products, workspace.timezone);
      count = r.added + r.updated;
      note = ` ${r.added} new, ${r.updated} updated.${people.length > batch.length ? ` Only the first ${AIRTABLE_MAX.toLocaleString("en-US")} were sent.` : ""}`;
      url = `https://airtable.com/${s.base}/${s.tableId}`;
    } else {
      const s = secrets as SheetsSecrets;
      const token = await googleToken(db, connection, s);
      const rows = peopleRows(people, products, workspace.timezone);
      url = s.url;
      try {
        await sheetsWrite(token, s.spreadsheetId, rows);
      } catch (err) {
        // The sheet was deleted, so start a new one.
        if (!(err instanceof ToolError) || err.status !== 404) throw err;
        const sheet = await sheetsCreate(token);
        const latest = readSecrets<SheetsSecrets>(await getConnection(db, workspace.id, id)) ?? s;
        await upsertConnection(db, { workspaceId: workspace.id, integrationId: id, secrets: { ...latest, ...sheet } });
        await sheetsWrite(token, sheet.spreadsheetId, rows);
        url = sheet.url;
      }
    }
    await logActivity(db, { workspaceId: workspace.id, userId: user.id, level: "success", message: `${user.name} sent ${count} people from Sales to ${name}.` });
    return { message: `Sent ${count.toLocaleString("en-US")} ${count === 1 ? "person" : "people"} to ${name}.${note}`, url };
  } catch (err) {
    return { error: reason(err) };
  }
}
