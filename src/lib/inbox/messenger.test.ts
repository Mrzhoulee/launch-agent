import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { inboxMessages, workspaces, type Workspace } from "../db/schema";
import { createWorkspace, upsertConnection } from "../store";
import { checkInbox, sendInboxReply, sourceStates } from "./index";

/** Messages to a Facebook Page show up in the Inbox once, and answers follow Facebook's 24 hour rule. */

let db: Db;
let ws: Workspace;
let threads: unknown[] = [];
let sent: Array<{ url: string; body: Record<string, unknown>; auth?: string }> = [];

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const msg = (id: string, from: string, text: string | undefined, minutes: number) => ({ id, created_time: ago(minutes), from: { id: from, name: from === "PAGE" ? "Ignita" : "Dana" }, message: text });
const thread = (id: string, messages: ReturnType<typeof msg>[]) => ({ id, updated_time: messages[0]!.created_time, participants: { data: [] }, messages: { data: messages } });
const rows = () => db.select().from(inboxMessages).where(and(eq(inboxMessages.workspaceId, ws.id), eq(inboxMessages.source, "messenger")));

beforeAll(async () => {
  db = await getDb();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (String(url).includes("/conversations?")) return new Response(JSON.stringify({ data: threads }));
      if (String(url).endsWith("/messages")) {
        sent.push({ url: String(url), body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).authorization });
        return new Response(JSON.stringify({ message_id: "m_out" }));
      }
      return new Response("{}");
    }),
  );
});

beforeEach(async () => {
  ws = await createWorkspace(db, { name: "Page", timezone: "Asia/Bangkok" });
  [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "messenger", secrets: { pageId: "PAGE", pageToken: "pt", pageName: "Ignita" }, connected: true });
  threads = [];
  sent = [];
});

describe("Messenger in the Inbox", () => {
  it("joins what someone wrote since the last answer into one message", async () => {
    threads = [thread("t1", [msg("m4", "U1", "And is there a trial?", 2), msg("m3", "U1", "How much is it?", 3), msg("m2", "PAGE", "Hello!", 60), msg("m1", "U1", "Hi", 61)])];
    await checkInbox(db, ws);
    await checkInbox(db, ws);
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ body: "How much is it?\nAnd is there a trial?", fromName: "Dana", externalId: "m4" });
  });

  it("skips conversations the Page already answered, but not after an instant reply", async () => {
    const at = Date.now() - 5 * 60_000;
    const instant = { ...msg("m2", "PAGE", "Thanks, we will get back to you", 0), created_time: new Date(at + 2000).toISOString() };
    threads = [thread("t1", [msg("a2", "PAGE", "Sure", 1), msg("a1", "U1", "Help?", 9)]), thread("t2", [instant, { ...msg("m1", "U2", "Price?", 0), created_time: new Date(at).toISOString() }])];
    await checkInbox(db, ws);
    expect((await rows()).map((r) => r.body)).toEqual(["Price?"]);
  });

  it("closes the older message when they write again, or when someone answers in Messenger", async () => {
    threads = [thread("t1", [msg("m1", "U1", "Price?", 30)])];
    await checkInbox(db, ws);
    threads = [thread("t1", [msg("m2", "U1", "Anyone there?", 5), msg("m1", "U1", "Price?", 30)])];
    await checkInbox(db, ws);
    let all = await rows();
    expect(all.find((r) => r.externalId === "m1")?.status).toBe("skipped");
    expect(all.find((r) => r.externalId === "m2")?.body).toBe("Price?\nAnyone there?");
    threads = [thread("t1", [msg("m3", "PAGE", "It is $9", 1), msg("m2", "U1", "Anyone there?", 5)])];
    await checkInbox(db, ws);
    all = await rows();
    expect(all.every((r) => r.status === "skipped")).toBe(true);
  });

  it("leaves a photo without words for a person", async () => {
    threads = [thread("t1", [msg("m1", "U1", undefined, 3)])];
    await checkInbox(db, ws);
    expect((await rows())[0]).toMatchObject({ status: "needs_you", reason: expect.stringContaining("photo") });
  });

  it("answers from the Page, and says so when no person read it first", async () => {
    threads = [thread("t1", [msg("m1", "U1", "Price?", 3)]), thread("t2", [msg("n1", "U2", "Price?", 3)])];
    await checkInbox(db, ws);
    const [a, b] = await rows();
    await sendInboxReply(db, ws, a!.id, "It starts at $9.", "usr_1");
    await sendInboxReply(db, ws, b!.id, "It starts at $9.", null);
    expect(sent[0]).toMatchObject({ auth: "Bearer pt", body: { messaging_type: "RESPONSE", message: { text: "It starts at $9." } } });
    expect(sent[0]!.url).toMatch(/\/PAGE\/messages$/);
    expect(sent[1]!.body.message).toEqual({ text: "Automated reply: It starts at $9." });
  });

  it("does not try to answer after 24 hours", async () => {
    threads = [thread("t1", [msg("m1", "U1", "Price?", 3)])];
    await checkInbox(db, ws);
    const [row] = await rows();
    await db.update(inboxMessages).set({ receivedAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(inboxMessages.id, row!.id));
    await expect(sendInboxReply(db, ws, row!.id, "Hi", "usr_1")).rejects.toThrow(/within 24 hours/);
    expect(sent).toHaveLength(0);
  });

  it("shows a source only when it is connected or open to everyone", async () => {
    const states = await sourceStates(db, ws.id);
    expect(states.map((s) => s.source)).toContain("messenger");
    expect(states.map((s) => s.source)).not.toContain("outlook");
  });
});
