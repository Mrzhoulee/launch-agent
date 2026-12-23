import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signUp } from "../accounts";
import { addDraft } from "../agent/draft-fixture";
import { encryptJson } from "../crypto";
import { getDb, type Db } from "../db";
import { actions, connections, launches, workspaces, type Action, type User, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { handleClick } from "./click";
import { draftVersion } from "./message";
import { linkPerson, readLinkToken } from "./people";
import type { Click } from "./request";

let db: Db;
let maya: User;
let workspace: Workspace;
let sent: string[];
let discordWorks = true;
const LATER = new Date("2027-01-14T18:00:00Z");
const PAST = () => new Date(Date.now() - 1000);

const reload = async (a: Action) => (await db.select().from(actions).where(eq(actions.id, a.id)))[0]!;
const press = (a: Action, fields: Partial<Click> = {}): Click => ({
  kind: "approve",
  draftId: a.id,
  version: draftVersion(a),
  teamId: "T1",
  slackId: "T1:U1",
  slackName: "maya",
  responseUrl: "https://hooks.slack.com/actions/T1/1/abc",
  ...fields,
});
type Block = { type: string; text?: { text: string }; elements?: { action_id?: string; text?: { text: string } | string; url?: string; value?: string }[] };
const parts = (answer: Awaited<ReturnType<typeof handleClick>>) => {
  const m = "replace" in answer ? answer.replace : answer.whisper;
  const blocks = m.blocks as Block[];
  return {
    how: "replace" in answer ? "replace" : "whisper",
    text: m.text,
    all: JSON.stringify(blocks),
    buttons: blocks.filter((b) => b.type === "actions").flatMap((b) => b.elements!.map((e) => e.action_id)),
    link: blocks.filter((b) => b.type === "actions").flatMap((b) => b.elements!).find((e) => e.url)?.url,
  };
};

beforeAll(async () => {
  db = await getDb();
  ({ user: maya, workspace } = await signUp(db, { name: "Maya Chen", email: "maya@click.example", company: "Trail Notes", password: "a long enough password", timezone: "UTC" }));
  await db.update(workspaces).set({ quietStart: null, quietEnd: null, plan: "starter", planStatus: "active" }).where(eq(workspaces.id, workspace.id));
  const connect = (integrationId: "slack" | "discord", secrets: unknown) =>
    db.insert(connections).values({ id: newId("con"), workspaceId: workspace.id, integrationId, secrets: encryptJson(secrets), connectedAt: new Date() });
  await connect("slack", { url: "https://hooks.slack.com/services/T1/B1/x", teamId: "T1" });
  await connect("discord", { url: "https://discord.com/api/webhooks/1/x" });
  await linkPerson(db, { workspaceId: workspace.id, slackId: "T1:U1", userId: maya.id });
});

beforeEach(() => {
  sent = [];
  discordWorks = true;
  vi.stubEnv("APP_URL", "https://www.ignita.dev");
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (!discordWorks) return new Response("nope", { status: 500 });
    sent.push(JSON.parse(String(init.body)).content);
    return new Response("{}");
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("pressing Approve", () => {
  it("approves it, says who and when, and takes the buttons away", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hello later" }, { scheduledFor: LATER });
    const a = parts(await handleClick(db, press(draft)));
    expect(a).toMatchObject({ how: "replace", text: "Approved by Maya Chen. Goes out Thu, Jan 14, 6:00 PM.", buttons: [] });
    expect(a.all).toContain("Hello later");
    expect(await reload(draft)).toMatchObject({ status: "approved", decidedBy: maya.id });
  });

  it("sends it when it is due, and says it went out", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hello now" }, { scheduledFor: PAST() });
    expect(parts(await handleClick(db, press(draft))).text).toBe("Approved by Maya Chen. Posted to Discord.");
    expect(sent).toEqual(["Hello now"]);
  });

  it("says why when it could not go out", async () => {
    discordWorks = false;
    const draft = await addDraft(db, workspace, { kind: "message", text: "Broken" }, { scheduledFor: PAST() });
    const a = parts(await handleClick(db, press(draft)));
    expect(a.text).toBe("Approved by Maya Chen, but it did not go out. Discord returned 500. nope");
    expect(a.link).toBe("https://www.ignita.dev/app");
  });

  it("says when it waits for the agent to be resumed", async () => {
    await db.update(workspaces).set({ paused: true }).where(eq(workspaces.id, workspace.id));
    const draft = await addDraft(db, workspace, { kind: "message", text: "Paused" }, { scheduledFor: PAST() });
    expect(parts(await handleClick(db, press(draft))).text).toBe("Approved by Maya Chen. The agent is paused, so it goes out when you resume it in Ignita.");
    await db.update(workspaces).set({ paused: false }).where(eq(workspaces.id, workspace.id));
    expect(sent).toEqual([]);
  });

  it("gives the person the way to post it when Ignita cannot post there", async () => {
    const draft = await addDraft(db, workspace, { kind: "post", text: "Hi hikers" }, { tool: "threads", scheduledFor: PAST() });
    const a = parts(await handleClick(db, press(draft)));
    expect(a.text).toBe("Approved by Maya Chen. Now post it in Threads.");
    expect(a.link).toMatch(/^https:\/\/www\.threads\.(net|com)\/intent\/post\?text=Hi/);
    const later = await addDraft(db, workspace, { kind: "post", text: "Hi later" }, { tool: "threads", scheduledFor: LATER });
    expect(parts(await handleClick(db, press(later))).text).toBe("Approved by Maya Chen. On Thu, Jan 14, 6:00 PM it will be in Ignita, ready for you to post in Threads.");
  });

  it("never makes a link Slack would refuse for being too long", async () => {
    const draft = await addDraft(db, workspace, { kind: "listing", title: "Trail Notes", tagline: "", body: "é ".repeat(1500), firstComment: "" }, { tool: "reddit", scheduledFor: PAST() });
    const a = parts(await handleClick(db, press(draft)));
    expect(a.link!.length).toBeLessThanOrEqual(3000);
  });
});

describe("pressing Deny", () => {
  it("stops it for good", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "No" });
    expect(parts(await handleClick(db, press(draft, { kind: "deny" })))).toMatchObject({ how: "replace", text: "Denied by Maya Chen. It will not go out.", buttons: [] });
    expect((await reload(draft)).status).toBe("rejected");
  });
});

describe("a button that is out of date", () => {
  it("does not approve a draft that changed since, and shows the new one", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Old words" }, { scheduledFor: LATER });
    await db.update(actions).set({ payload: { kind: "message", text: "New words" } }).where(eq(actions.id, draft.id));
    const a = parts(await handleClick(db, press(draft)));
    expect((await reload(draft)).status).toBe("pending");
    expect(a).toMatchObject({ how: "replace", buttons: ["approve", "deny", "open"] });
    expect(a.all).toContain("New words");
    expect(a.all).toContain("This changed in Ignita after it was posted here.");
    expect(parts(await handleClick(db, press(await reload(draft)))).text).toMatch(/^Approved by Maya Chen/);
  });

  it("says what already happened on the website", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Done there" }, { status: "rejected", decidedBy: maya.id });
    expect(parts(await handleClick(db, press(draft)))).toMatchObject({ how: "replace", text: "Denied by Maya Chen. It will not go out.", buttons: [] });
  });

  it("says when the draft is gone", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Gone" });
    await db.delete(launches).where(eq(launches.id, draft.launchId));
    expect(parts(await handleClick(db, press(draft)))).toMatchObject({ how: "replace", text: "This draft is no longer in Ignita.", buttons: [] });
  });

  it("decides once and sends once when two people press together", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Together" }, { scheduledFor: PAST() });
    const both = await Promise.all([handleClick(db, press(draft)), handleClick(db, press(draft))]);
    expect(sent).toEqual(["Together"]);
    for (const answer of both) expect(parts(answer).text).toMatch(/^Approved by Maya Chen\./);
  });

  it("loses the Approve button when a word was banned since", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "A game changer" }, { scheduledFor: LATER });
    await db.update(workspaces).set({ bannedWords: ["game changer"] }).where(eq(workspaces.id, workspace.id));
    const a = parts(await handleClick(db, press(draft)));
    await db.update(workspaces).set({ bannedWords: [] }).where(eq(workspaces.id, workspace.id));
    expect(a).toMatchObject({ how: "replace", buttons: ["deny", "open"] });
    expect(a.all).toContain("Uses words you banned: game changer.");
    expect((await reload(draft)).status).toBe("pending");
  });
});

describe("someone who may not approve", () => {
  it("gets a private note with their own link, and nothing goes out", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Team only" }, { scheduledFor: PAST() });
    const a = parts(await handleClick(db, press(draft, { slackId: "T1:U2", slackName: "tim" })));
    expect(a.how).toBe("whisper");
    expect(a.text).toBe("Only people on the Trail Notes team in Ignita can approve this. If you are on the team, link your account once.");
    const url = new URL(a.link!);
    expect(url.origin + url.pathname).toBe("https://www.ignita.dev/slack/link");
    expect(readLinkToken(url.searchParams.get("token")!)).toEqual({ workspaceId: workspace.id, slackId: "T1:U2", slackName: "tim" });
    expect((await reload(draft)).status).toBe("pending");
    expect(sent).toEqual([]);
  });

  it("learns nothing from another Slack, even with a real draft's id and a linked person", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Secret plan" }, { scheduledFor: PAST() });
    const a = parts(await handleClick(db, press(draft, { teamId: "T9" })));
    expect(a).toMatchObject({ how: "whisper", buttons: [] });
    expect(a.text).toBe("This can only be approved in the Slack it was sent to, or in Ignita.");
    expect(a.all).not.toMatch(/Secret|Trail/);
    expect((await reload(draft)).status).toBe("pending");
  });
});
