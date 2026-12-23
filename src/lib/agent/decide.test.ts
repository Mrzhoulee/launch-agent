import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signUp } from "../accounts";
import { getDb, type Db } from "../db";
import { actions, connections, type Action, type User, type Workspace } from "../db/schema";
import { encryptJson } from "../crypto";
import { newId } from "../ids";
import { approveDraft, denyDraft } from "./decide";
import { addDraft } from "./draft-fixture";

let db: Db;
let user: User;
let workspace: Workspace;
let sent: string[];
const HOOK = "https://discord.com/api/webhooks/1/x";
const LATER = new Date("2027-01-14T18:00:00Z");
const reload = async (a: Action) => (await db.select().from(actions).where(eq(actions.id, a.id)))[0]!;

beforeAll(async () => {
  db = await getDb();
  const made = await signUp(db, { name: "Maya Chen", email: "maya@decide.example", company: "Trail Notes", password: "a long enough password", timezone: "UTC" });
  user = made.user;
  workspace = { ...made.workspace, quietStart: null, quietEnd: null };
  await db.insert(connections).values({ id: newId("con"), workspaceId: workspace.id, integrationId: "discord", secrets: encryptJson({ url: HOOK }), connectedAt: new Date() });
});

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).content);
    return new Response("{}");
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("approving a draft", () => {
  it("schedules one that is not due yet, and keeps who approved it", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hello later" }, { scheduledFor: LATER });
    const res = await approveDraft(db, workspace, user.id, draft);
    expect(res).toMatchObject({ action: { status: "approved", decidedBy: user.id, edited: false } });
    expect((await reload(draft)).status).toBe("approved");
    expect(sent).toEqual([]);
  });

  it("sends one that is due", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hello now" }, { scheduledFor: new Date(Date.now() - 1000) });
    const res = await approveDraft(db, workspace, user.id, draft);
    expect(res).toMatchObject({ action: { status: "executed", result: { note: "Posted to Discord." } } });
    expect(sent).toEqual(["Hello now"]);
  });

  it("holds one that is due while the agent is paused or it is quiet hours", async () => {
    const paused = await addDraft(db, workspace, { kind: "message", text: "Paused" }, { scheduledFor: new Date(Date.now() - 1000) });
    const a = await approveDraft(db, { ...workspace, paused: true }, user.id, paused);
    expect(a).toMatchObject({ note: "Approved. The agent is paused, so it goes out when you resume." });
    const quiet = await addDraft(db, workspace, { kind: "message", text: "Quiet" }, { scheduledFor: new Date(Date.now() - 1000) });
    const hour = new Date().getUTCHours();
    const b = await approveDraft(db, { ...workspace, quietStart: hour, quietEnd: (hour + 1) % 24 }, user.id, quiet);
    expect(b).toMatchObject({ action: { status: "approved" }, note: "Approved. It goes out when quiet hours end." });
    expect(sent).toEqual([]);
  });

  it("refuses a draft with a blank to fill in", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hi [club name]" });
    expect(await approveDraft(db, workspace, user.id, draft)).toEqual({ error: "Fill in [club name] before approving." });
    expect((await reload(draft)).status).toBe("pending");
  });

  it("saves the person's own words when they changed it", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hi [club name]" }, { scheduledFor: LATER });
    const res = await approveDraft(db, workspace, user.id, draft, { kind: "message", text: "Hi Ridge Runners" });
    expect(res).toMatchObject({ action: { status: "approved", edited: true, payload: { text: "Hi Ridge Runners" } } });
  });

  it("decides once, when two people approve together", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Only once" }, { scheduledFor: new Date(Date.now() - 1000) });
    const both = await Promise.all([approveDraft(db, workspace, user.id, draft), approveDraft(db, workspace, user.id, draft)]);
    expect(both.filter((r) => "error" in r)).toEqual([{ error: "This item was already handled." }]);
    expect(sent).toEqual(["Only once"]);
  });
});

describe("denying a draft", () => {
  it("stops it for good, once", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "No thanks" });
    expect(await denyDraft(db, draft, user.id)).toMatchObject({ status: "rejected", decidedBy: user.id });
    expect(await denyDraft(db, draft, user.id)).toBeNull();
    expect(await approveDraft(db, workspace, user.id, draft)).toEqual({ error: "This item was already handled." });
  });
});
