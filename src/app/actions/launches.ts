"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { ClaudeUnavailableError } from "@/lib/agent/claude";
import {
  addTask,
  createLaunch,
  duplicateLaunch,
  LaunchError,
  moveLaunchDate,
  planInBackground,
  planLaunch,
  removeTasks,
  updateChecklist,
  updateTask,
} from "@/lib/agent/launches";
import { buildPrepKit } from "@/lib/agent/prep";
import { helpWithPrep } from "@/lib/agent/prep-help";
import { analyzeProduct } from "@/lib/agent/product";
import { quickStart, readSetup, type QuickStart } from "@/lib/agent/quickstart";
import { draftTaskNow } from "@/lib/agent/runner";
import { requireWorkspace } from "@/lib/auth/session";
import { assertClaudeRoom, assertLaunchRoom, LimitError, lockedToolMessage, toolAllowed } from "@/lib/billing/usage";
import { contactsInGroups } from "@/lib/contact-book";
import { parseContacts } from "@/lib/contacts";
import { goalEntries, launches, media, tasks } from "@/lib/db/schema";
import { CATALOG, isChannel } from "@/lib/integrations/catalog";
import { ToolError } from "@/lib/integrations/http";
import { plausibleVisitors, stripeNewCustomers, analyticsVisitors, calendlyBooked, type AnalyticsSecrets, type CalendlySecrets } from "@/lib/integrations/metrics";
import { asanaTasks, BOARD_TOOLS, clickupTasks, trelloCards, type AsanaSecrets, type BoardTool, type ClickUpSecrets, type TrelloSecrets } from "@/lib/integrations/boards";
import { googleToken } from "@/lib/integrations/execute";
import { linearCreateIssues, notionPublish, type LinearSecrets, type NotionSecrets } from "@/lib/integrations/prep";
import { freshToken } from "@/lib/integrations/oauth";
import { newId } from "@/lib/ids";
import { isHttpUrl } from "@/lib/links";
import { PageError } from "@/lib/page-reader";
import { attachToPendingPosts } from "@/lib/media";
import { getConnection, logActivity, readSecrets } from "@/lib/store";
import { isDate, localDate, zonedToInstant } from "@/lib/time";
import { goalNumber } from "@/lib/goal";
import { GOAL_SOURCES, INTEGRATION_IDS, LAUNCH_TYPES, type ActionKind, type GoalSource, type IntegrationId, type LaunchStatus, type LaunchType, type ProductBrief } from "@/lib/types";
import { loadToolOptions, readyTools } from "@/lib/tool-options";
import type { ToolOption } from "@/components/launch-form";
import { z } from "zod";
import { appUrl } from "@/lib/config";
import { secretToken } from "@/lib/ids";
import { setPlanPublic, sharedPlanUrl } from "@/lib/share";
import { featureUnlocked, launchedFriends, unlockMessage } from "@/lib/referrals";
import type { FormState, Result } from "./types";

function refresh() {
  revalidatePath("/app", "layout");
}

function isIntegration(id: string): id is IntegrationId {
  return (INTEGRATION_IDS as readonly string[]).includes(id);
}

function message(err: unknown): string {
  if (err instanceof LaunchError || err instanceof ToolError || err instanceof ClaudeUnavailableError || err instanceof PageError || err instanceof LimitError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

async function ownLaunch(launchId: string) {
  const session = await requireWorkspace();
  const [launch] = await session.db
    .select()
    .from(launches)
    .where(and(eq(launches.id, launchId), eq(launches.workspaceId, session.workspace.id)))
    .limit(1);
  if (!launch) throw new LaunchError("That launch does not exist.");
  return { ...session, launch };
}

// Setup

export async function quickStartAction(input: { link: string; notes: string }): Promise<{ error?: string; setup?: QuickStart }> {
  const { db, workspace } = await requireWorkspace();
  try {
    const ready = readyTools(await loadToolOptions(db, workspace));
    const given = { link: String(input?.link ?? "").slice(0, 2000), notes: String(input?.notes ?? "").slice(0, 2000), ready };
    return { setup: await quickStart(workspace.id, given, localDate(new Date(), workspace.timezone)) };
  } catch (err) {
    return { error: message(err) };
  }
}

// Step by step setup

/** Step 4 of the setup: Claude reads the page once and fills in the launch. */
export async function readSetupAction(input: {
  link: string;
  notes: string;
  situation: string;
  type: string;
  date: string;
}): Promise<{ error?: string; setup?: QuickStart; brief?: ProductBrief | null }> {
  const { db, workspace } = await requireWorkspace();
  const type = (LAUNCH_TYPES as readonly string[]).includes(String(input?.type)) ? (input.type as LaunchType) : null;
  const date = isDate(String(input?.date ?? "")) ? String(input.date) : null;
  try {
    return await readSetup(
      workspace.id,
      {
        link: String(input?.link ?? "").slice(0, 2000),
        notes: String(input?.notes ?? "").slice(0, 2000),
        situation: String(input?.situation ?? "").slice(0, 200),
        type,
        date,
        ready: readyTools(await loadToolOptions(db, workspace)),
      },
      localDate(new Date(), workspace.timezone),
    );
  } catch (err) {
    return { error: message(err) };
  }
}

/** Step 5 of the setup asks again when the person comes back from connecting a tool. */
export async function toolOptionsAction(): Promise<ToolOption[]> {
  const { db, workspace } = await requireWorkspace();
  return loadToolOptions(db, workspace);
}

const setupBrief = z.object({
  by: z.enum(["claude", "page"]),
  url: z.string().max(2000),
  readAt: z.string().max(40),
  pageTitle: z.string().max(300),
  summary: z.string().max(2000),
  whatItDoes: z.string().max(1000),
  whoItsFor: z.string().max(1000),
  features: z.array(z.string().max(200)).max(8),
  pricing: z.string().max(1000),
  callToAction: z.string().max(500),
  gaps: z.array(z.string().max(500)).max(4),
  thin: z.boolean().optional(),
});

/** The end of the setup: creates the launch with the brief Claude already read, then opens it. */
export async function createFromSetupAction(input: {
  name: string;
  type: string;
  product: string;
  audience: string;
  goal: string;
  launchDate: string;
  link: string;
  channels: string[];
  brief: unknown;
  voice?: string;
}): Promise<{ error?: string }> {
  const text = (v: unknown) => String(v ?? "").trim();
  const values = {
    name: text(input?.name),
    type: text(input?.type),
    product: text(input?.product),
    audience: text(input?.audience),
    goal: text(input?.goal),
    launchDate: text(input?.launchDate),
    link: text(input?.link),
    voice: text(input?.voice),
  };
  const channels = (Array.isArray(input?.channels) ? input.channels : []).map(String).filter(isIntegration).filter(isChannel);
  if (!values.name) return { error: "Give the launch a name." };
  if (!(LAUNCH_TYPES as readonly string[]).includes(values.type)) return { error: "Pick what you are using Ignita for." };
  if (!values.product) return { error: "Say what you are launching." };
  if (!values.audience) return { error: "Say who it is for." };
  if (!values.goal) return { error: "Set a goal so Claude knows what to push for." };
  if (!isDate(values.launchDate)) return { error: "Pick a date." };
  if (!isHttpUrl(values.link)) return { error: "The link should start with https://" };
  if (channels.length === 0) return { error: "Pick at least one tool for Claude to use." };
  const parsed = input?.brief == null ? null : setupBrief.safeParse(input.brief);
  const brief = parsed?.success ? (parsed.data as ProductBrief) : null;

  const { db, workspace, user } = await requireWorkspace();
  if (values.launchDate < localDate(new Date(), workspace.timezone)) return { error: "That date has already passed. Go back and pick a new one." };
  try {
    await assertLaunchRoom(db, workspace);
    await assertClaudeRoom(db, workspace);
  } catch (err) {
    return { error: message(err) };
  }

  let id: string;
  try {
    const launch = await createLaunch(
      db,
      workspace,
      {
        name: values.name.slice(0, 120),
        type: values.type as LaunchType,
        product: values.product.slice(0, 1000),
        audience: values.audience.slice(0, 500),
        goal: values.goal.slice(0, 500),
        goalTarget: goalNumber(values.goal),
        voice: values.voice.slice(0, 500),
        link: values.link,
        launchDate: values.launchDate,
        channels,
        contacts: [],
      },
      { userId: user.id, brief, plan: "later" },
    );
    // The launch opens now. Claude writes the plan after the page has moved on.
    after(() => planInBackground(db, workspace, launch, user.id));
    id = launch.id;
  } catch (err) {
    return { error: `The launch could not be created: ${message(err)}` };
  }
  refresh();
  redirect(`/app/launches/${id}`);
}

export async function createLaunchAction(_prev: FormState, form: FormData): Promise<FormState> {
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const values = {
    name: text("name"),
    type: text("type"),
    product: text("product"),
    audience: text("audience"),
    goal: text("goal"),
    goalTarget: text("goalTarget"),
    voice: text("voice"),
    link: text("link"),
    launchDate: text("launchDate"),
    contacts: text("contacts"),
  };
  const channels = form.getAll("channels").map(String).filter(isIntegration).filter(isChannel);
  const groups = form.getAll("groups").map(String);
  const fail = (error: string): FormState => ({ error, values: { ...values, channels: channels.join(","), groups: groups.join("|") } });

  if (!values.name) return fail("Give the launch a name.");
  if (!(LAUNCH_TYPES as readonly string[]).includes(values.type)) return fail("Pick a launch type.");
  if (!values.product) return fail("Say what you are launching.");
  if (!values.audience) return fail("Say who it is for.");
  if (!values.goal) return fail("Set a goal so Claude knows what to push for.");
  if (!isDate(values.launchDate)) return fail("Pick a launch date.");
  if (!values.link) return fail("Add the link to your product page. Claude reads it to learn the product.");
  if (!isHttpUrl(values.link)) return fail("The link should start with https://");
  if (channels.length === 0) return fail("Pick at least one tool for the agent to use.");
  // The full form has one Goal field now; its number feeds the goal tracker.
  const goalTarget = values.goalTarget ? Number(values.goalTarget.replace(/[,\s]/g, "")) : goalNumber(values.goal);
  if (goalTarget !== null && (!Number.isFinite(goalTarget) || goalTarget < 0)) return fail("The goal number should be a positive number.");

  const { contacts: typed, invalid } = parseContacts(values.contacts);
  if (invalid.length > 0) return fail(`These contact lines need a valid email: ${invalid.slice(0, 3).join("; ")}`);

  const { db, workspace, user } = await requireWorkspace();
  if (values.launchDate < localDate(new Date(), workspace.timezone)) return fail("The launch date has already passed.");
  try {
    await assertLaunchRoom(db, workspace);
    await assertClaudeRoom(db, workspace);
  } catch (err) {
    return fail(message(err));
  }

  const fromGroups = await contactsInGroups(db, workspace.id, groups);
  const seen = new Set<string>();
  const contacts = [...fromGroups, ...typed].filter((c) => {
    const key = c.email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  let id: string;
  try {
    const launch = await createLaunch(
      db,
      workspace,
      {
        name: values.name.slice(0, 120),
        type: values.type as LaunchType,
        product: values.product.slice(0, 1000),
        audience: values.audience.slice(0, 500),
        goal: values.goal.slice(0, 500),
        goalTarget: goalTarget === null ? null : Math.round(goalTarget),
        voice: values.voice.slice(0, 500),
        link: values.link,
        launchDate: values.launchDate,
        channels,
        contacts: contacts.slice(0, 500),
      },
      { userId: user.id, plan: "later" },
    );
    after(() => planInBackground(db, workspace, launch, user.id));
    id = launch.id;
  } catch (err) {
    return fail(`The launch could not be created: ${message(err)}`);
  }
  refresh();
  redirect(`/app/launches/${id}`);
}

export async function replanAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace, launch } = await ownLaunch(launchId);
    await planLaunch(db, workspace, launch);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

export async function setLaunchStatusAction(launchId: string, status: LaunchStatus): Promise<Result> {
  const { db, workspace, launch, user } = await ownLaunch(launchId);
  if (launch.status === "done" && status !== "done") {
    try {
      await assertLaunchRoom(db, workspace);
    } catch (err) {
      return { error: message(err) };
    }
  }
  await db.update(launches).set({ status }).where(eq(launches.id, launch.id));
  await logActivity(db, {
    workspaceId: workspace.id,
    launchId: launch.id,
    userId: user.id,
    message:
      status === "paused"
        ? `${user.name} paused this launch. Nothing will be drafted or sent for it.`
        : status === "done"
          ? `${user.name} archived this launch.`
          : `${user.name} resumed this launch.`,
  });
  refresh();
  return {};
}

export async function moveLaunchAction(launchId: string, date: string): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    const { moved } = await moveLaunchDate(db, workspace, launch, date, user.id);
    refresh();
    return { message: `Moved. ${moved} planned ${moved === 1 ? "task" : "tasks"} moved with it.` };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function duplicateLaunchAction(launchId: string, name: string, date: string): Promise<Result> {
  let id: string;
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    if (!name.trim()) return { error: "Name the copy." };
    if (date < localDate(new Date(), workspace.timezone)) return { error: "Pick a date that has not passed." };
    await assertLaunchRoom(db, workspace);
    id = (await duplicateLaunch(db, workspace, launch, { name: name.trim().slice(0, 120), launchDate: date, userId: user.id })).id;
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect(`/app/launches/${id}`);
}

// Tasks

export async function addTaskAction(launchId: string, input: { date: string; time: string; channel: string; kind: string; title: string; brief: string }): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    if (!isIntegration(input.channel)) return { error: "Pick a tool." };
    await addTask(db, workspace, launch, { ...input, channel: input.channel, kind: input.kind as ActionKind }, user.id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

export async function updateTaskAction(launchId: string, taskId: string, input: { date?: string; time?: string; title?: string; brief?: string }): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    await updateTask(db, workspace, launch, taskId, input, user.id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

export async function removeTasksAction(launchId: string, taskIds: string[]): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    await removeTasks(db, workspace, launch, taskIds, user.id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

// Readiness checklist

// Product page

/** Claude reads the launch's product page and writes what it learned. */
export async function analyzeProductAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    if (!launch.link) return { error: "Add the product page link first." };
    const brief = await analyzeProduct(launch);
    await db.update(launches).set({ productBrief: brief }).where(and(eq(launches.id, launch.id), eq(launches.workspaceId, workspace.id)));
    await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId: user.id, message: `Claude read the product page at ${new URL(brief.url).hostname}.` });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

/** Sets the product page link, then has Claude read it. */
export async function setLaunchLinkAction(launchId: string, link: string): Promise<Result> {
  const url = link.trim();
  if (!isHttpUrl(url)) return { error: "The link should start with https://" };
  try {
    const { db, workspace, launch } = await ownLaunch(launchId);
    await db.update(launches).set({ link: url.slice(0, 2000), productBrief: null }).where(and(eq(launches.id, launch.id), eq(launches.workspaceId, workspace.id)));
  } catch (err) {
    return { error: message(err) };
  }
  return analyzeProductAction(launchId);
}

// Do it now

/** Claude writes one planned step right away. It goes to the queue, or out at once for tools set to send on their own. */
export async function doTaskNowAction(launchId: string, taskId: string): Promise<Result> {
  try {
    const { db, workspace } = await ownLaunch(launchId);
    const done = await draftTaskNow(db, workspace, launchId, taskId);
    refresh();
    if (done.sent > 0) return { message: "Done. It went out." };
    if (done.auto && done.held > 0) return { message: "Written. It goes out when quiet hours end or when you resume sending." };
    if (done.count === 0) return { message: "Claude had nothing to write for this one." };
    return {
      message:
        done.count === 1
          ? "Written. It is waiting for your OK in the queue."
          : `Written. ${done.count} messages are waiting for your OK in the queue.`,
    };
  } catch (err) {
    return { error: message(err) };
  }
}

/** Claude writes the steps for one prep to-do, and a first draft when it needs something written. */
export async function prepHelpAction(launchId: string, itemId: string): Promise<Result & { how?: string }> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    const item = launch.checklist.find((i) => i.id === itemId);
    if (!item) return { error: "That to-do no longer exists." };
    const how = await helpWithPrep(workspace, launch, item);
    await updateChecklist(db, workspace, launch, { setHow: { id: item.id, how } }, user);
    refresh();
    return { how };
  } catch (err) {
    return { error: message(err) };
  }
}

// Prep kit

export async function generatePrepKitAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    const kit = await buildPrepKit(workspace, launch);
    // Assets already ticked off stay ticked when the kit is rewritten.
    const ready = new Set((launch.prepKit?.assets ?? []).filter((a) => a.done).map((a) => a.item.trim().toLowerCase()));
    kit.assets = kit.assets.map((a) => ({ ...a, done: ready.has(a.item.trim().toLowerCase()) }));
    await db.update(launches).set({ prepKit: kit }).where(and(eq(launches.id, launch.id), eq(launches.workspaceId, workspace.id)));
    await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId: user.id, message: `Prep kit ${launch.prepKit ? "rewritten" : "written"} by ${kit.by === "claude" ? "Claude" : "the starter playbook"}.` });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

export async function togglePrepAssetAction(launchId: string, assetId: string, done: boolean): Promise<Result> {
  try {
    const { db, workspace, launch } = await ownLaunch(launchId);
    if (!launch.prepKit) return { error: "Write the prep kit first." };
    const assets = launch.prepKit.assets.map((a) => (a.id === assetId ? { ...a, done } : a));
    await db.update(launches).set({ prepKit: { ...launch.prepKit, assets } }).where(and(eq(launches.id, launch.id), eq(launches.workspaceId, workspace.id)));
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

// Images sent to Claude

/** Stops Claude using an image. Posts waiting for approval switch to the next newest image, or none. */
export async function removeImageAction(groupId: string): Promise<Result> {
  try {
    const { db, workspace } = await requireWorkspace();
    const [row] = await db
      .select({ launchId: media.launchId })
      .from(media)
      .where(and(eq(media.groupId, groupId), eq(media.workspaceId, workspace.id)))
      .limit(1);
    if (!row) return { error: "That image is already gone." };
    await db.delete(media).where(and(eq(media.groupId, groupId), eq(media.workspaceId, workspace.id)));
    await attachToPendingPosts(db, workspace.id, row.launchId);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

export async function checklistAction(
  launchId: string,
  change: { add?: string; toggle?: string; remove?: string; done?: boolean; setDue?: { id: string; date: string } },
): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    await updateChecklist(db, workspace, launch, change, user);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

export async function sendChecklistToLinearAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    if (!toolAllowed(workspace, "linear")) return { error: lockedToolMessage("linear") };
    const connection = await getConnection(db, workspace.id, "linear");
    const secrets = readSecrets<LinearSecrets>(connection);
    if (!connection || !secrets) return { error: "Connect Linear on the Tools page first." };
    const open = launch.checklist.filter((i) => !i.done);
    if (!open.length) return { message: "Everything is already done." };
    const ready = secrets.accessToken ? { ...secrets, accessToken: await freshToken(db, connection, "linear", { ...secrets, accessToken: secrets.accessToken }) } : secrets;
    const { created, url } = await linearCreateIssues(ready, launch, open);
    await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId: user.id, level: "success", message: `Created ${created} Linear issues from the checklist.` });
    return { message: `Created ${created} issues in Linear.${url ? ` First one: ${url}` : ""}` };
  } catch (err) {
    return { error: message(err) };
  }
}

/** Sends the open to-dos to Trello, Asana or ClickUp. */
export async function sendChecklistToBoardAction(launchId: string, tool: string): Promise<Result> {
  if (!(BOARD_TOOLS as readonly string[]).includes(tool)) return { error: "Unknown tool." };
  const id = tool as BoardTool;
  const name = CATALOG[id].name;
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    if (!toolAllowed(workspace, id)) return { error: lockedToolMessage(id) };
    const secrets = readSecrets<TrelloSecrets & AsanaSecrets & ClickUpSecrets>(await getConnection(db, workspace.id, id));
    if (!secrets) return { error: `Connect ${name} on the Tools page first.` };
    const open = launch.checklist.filter((i) => !i.done);
    if (!open.length) return { message: "Everything is already done." };
    const sent =
      id === "trello"
        ? await trelloCards(secrets, launch, open, workspace.timezone)
        : id === "asana"
          ? await asanaTasks(secrets, launch, open)
          : await clickupTasks(secrets, launch, open, workspace.timezone);
    await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId: user.id, level: "success", message: `Sent ${sent.created} to-dos to ${name}.` });
    if (sent.problem) return { error: `Sent ${sent.created} of ${sent.total} to-dos to ${name}, then it stopped: ${sent.problem}` };
    return { message: `Sent ${sent.created} ${sent.created === 1 ? "to-do" : "to-dos"} to ${name}.${sent.url ? ` First one: ${sent.url}` : ""}` };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function publishToNotionAction(launchId: string): Promise<Result> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    if (!toolAllowed(workspace, "notion")) return { error: lockedToolMessage("notion") };
    const secrets = readSecrets<NotionSecrets>(await getConnection(db, workspace.id, "notion"));
    if (!secrets) return { error: "Connect Notion on the Tools page first." };
    const plan = await db.select().from(tasks).where(eq(tasks.launchId, launch.id));
    plan.sort((a, b) => (a.dueDate + a.dueTime).localeCompare(b.dueDate + b.dueTime));
    const { url } = await notionPublish(secrets, launch, plan);
    await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId: user.id, level: "success", message: "Published the launch plan to Notion." });
    return { message: url };
  } catch (err) {
    return { error: message(err) };
  }
}

// Goal tracker

export async function logGoalAction(launchId: string, date: string, value: number): Promise<Result> {
  try {
    const { db, launch } = await ownLaunch(launchId);
    if (!isDate(date)) return { error: "Pick a date." };
    if (!Number.isFinite(value) || value < 0 || value > 1e9) return { error: "Use a positive number." };
    await db.insert(goalEntries).values({ id: newId("gol"), launchId: launch.id, date, value: Math.round(value), source: "manual", createdAt: new Date() });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return {};
}

export async function deleteGoalEntryAction(launchId: string, entryId: string): Promise<void> {
  const { db, launch } = await ownLaunch(launchId);
  await db.delete(goalEntries).where(and(eq(goalEntries.id, entryId), eq(goalEntries.launchId, launch.id)));
  refresh();
}

/** Pulls the running total since launch day from a connected tool. */
export async function syncGoalAction(launchId: string, source: GoalSource): Promise<Result> {
  if (!GOAL_SOURCES.includes(source)) return { error: "Unknown tool." };
  try {
    const { db, workspace, launch } = await ownLaunch(launchId);
    if (!toolAllowed(workspace, source)) return { error: lockedToolMessage(source) };
    const conn = await getConnection(db, workspace.id, source);
    const today = localDate(new Date(), workspace.timezone);
    const start = launch.launchDate < today ? launch.launchDate : today;
    let value: number;
    if (source === "stripe") {
      const s = readSecrets<{ apiKey: string }>(conn);
      if (!s) return { error: "Connect Stripe on the Tools page first." };
      value = await stripeNewCustomers(s.apiKey, zonedToInstant(start, "00:00", workspace.timezone));
    } else if (source === "calendly") {
      const s = readSecrets<CalendlySecrets>(conn);
      if (!s) return { error: "Connect Calendly on the Tools page first." };
      value = await calendlyBooked(s, zonedToInstant(start, "00:00", workspace.timezone));
    } else if (source === "google_analytics") {
      const s = readSecrets<AnalyticsSecrets>(conn);
      if (!conn || !s) return { error: "Connect Google Analytics on the Tools page first." };
      value = await analyticsVisitors(await googleToken(db, conn, s), s.property, start, today);
    } else {
      const s = readSecrets<{ apiKey: string; siteId: string }>(conn);
      if (!s) return { error: "Connect Plausible on the Tools page first." };
      value = await plausibleVisitors(s.apiKey, s.siteId, start, today);
    }
    await db.insert(goalEntries).values({ id: newId("gol"), launchId: launch.id, date: today, value, source, createdAt: new Date() });
    refresh();
    return { message: `${CATALOG[source].name}: ${value.toLocaleString("en-US")} since ${start}.` };
  } catch (err) {
    return { error: message(err) };
  }
}

/** Turns the public recap page on or off. Paid plans have it; on Free it unlocks after one invited friend launches. */
export async function setRecapAction(launchId: string, on: boolean): Promise<Result & { url?: string }> {
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) return { error: "That launch no longer exists." };
  if (on && !featureUnlocked(workspace, "recap", await launchedFriends(db, workspace.id))) return { error: unlockMessage("recap") };
  const token = on ? (launch.recapToken ?? secretToken()) : null;
  await db.update(launches).set({ recapToken: token }).where(eq(launches.id, launch.id));
  revalidatePath(`/app/launches/${launch.id}/report`);
  return on ? { url: `${appUrl()}/recap/${token}`, message: "Your recap page is public." } : { message: "Your recap page is off." };
}

/** Makes the plan public to anyone with the link, or private again. Every plan has this. */
export async function setPlanPublicAction(launchId: string, on: boolean): Promise<Result & { url?: string }> {
  try {
    const { db, workspace, launch, user } = await ownLaunch(launchId);
    const token = await setPlanPublic(db, launch, on);
    await logActivity(db, {
      workspaceId: workspace.id,
      launchId: launch.id,
      userId: user.id,
      message: on ? `${user.name} made this plan public.` : `${user.name} made this plan private.`,
    });
    refresh();
    return token ? { url: sharedPlanUrl(token) } : {};
  } catch (err) {
    return { error: message(err) };
  }
}
