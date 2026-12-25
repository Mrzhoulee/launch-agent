import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const google = vi.hoisted(() => ({ answered: [] as unknown[], sent: [] as string[], canRead: true }));
vi.mock("../integrations/google", async (orig) => ({
  ...(await orig<typeof import("../integrations/google")>()),
  gmailSend: vi.fn(async () => ({ id: "msg_1", threadId: "thr_1" })),
  gmailGetMessage: async () => ({ messageId: "<first@mail>" }),
  gmailListInbox: async () => google.answered,
  gmailSendInThread: vi.fn(async (_t: string, raw: string, thread: string) => {
    google.sent.push(`${thread}\n${Buffer.from(raw, "base64url").toString("utf8")}`);
    return { id: "msg_2" };
  }),
  canReadGmail: () => google.canRead,
}));
vi.mock("../integrations/execute", async (orig) => ({
  ...(await orig<typeof import("../integrations/execute")>()),
  googleToken: async () => "token",
}));

import { runAction } from "../agent/dispatch";
import { runAgent } from "../agent/runner";
import { getDb, type Db } from "../db";
import { actions, contacts, inboxMessages, launches, prospects, tasks, workspaces, type ProspectRow, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { createWorkspace, upsertConnection } from "../store";
import { queueDueFollowUps, queueEmailTask, sendFirstEmail, sendFollowUpEmail, setStage } from ".";

const SENT = new Date("2026-12-22T05:00:00Z");
const day = (n: number) => new Date(SENT.getTime() + n * 86_400_000 + 60_000);
let db: Db;
let ws: Workspace;
let launchId: string;

/** Someone whose first email went out through Ignita, after waiting in the Queue. */
async function emailed(over: Partial<ProspectRow> = {}): Promise<ProspectRow> {
  const created = new Date(SENT.getTime() - 60_000);
  const [p] = await db
    .insert(prospects)
    .values({
      id: newId("prs"),
      workspaceId: ws.id,
      launchId,
      name: "Dana Lee",
      email: "dana@fylla.io",
      link: "https://fylla.io",
      channel: "email",
      research: { fit: "strong", fitReason: "", hook: "", whyNow: "", source: "their page" },
      subject: "your launch",
      message: "Hi Dana, a question.",
      followUps: ["One idea for launch day.", "Should I close this out?"],
      stage: "draft",
      createdAt: created,
      updatedAt: created,
      ...over,
    })
    .returning();
  await queueEmailTask(db, ws, p!, "", created);
  await sendFirstEmail(db, ws, p!, SENT);
  return fresh(p!.id);
}
const fresh = async (id: string) => (await db.select().from(prospects).where(eq(prospects.id, id)))[0]!;
const waiting = (id: string) => db.select().from(actions).where(and(eq(actions.prospectId, id), eq(actions.status, "pending")));
async function approveAndSend(id: string, now: Date) {
  // Sending reads the clock itself.
  vi.useFakeTimers({ toFake: ["Date"], now });
  await db.update(actions).set({ status: "approved" }).where(eq(actions.id, id));
  return runAction(db, ws, id, { now });
}

describe("Follow ups in the Queue", () => {
  beforeAll(async () => {
    db = await getDb();
  });

  beforeEach(async () => {
    google.answered = [];
    google.sent = [];
    google.canRead = true;
    ws = await createWorkspace(db, { name: "Ignita", timezone: "Asia/Bangkok" });
    [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "gmail", secrets: { accessToken: "a", refreshToken: "r", scope: "gmail.send" }, connected: true });
    launchId = newId("lch");
    await db.insert(launches).values({
      id: launchId,
      workspaceId: ws.id,
      name: "CONNEX",
      type: "growth",
      status: "active",
      product: "Order management",
      audience: "Thai sellers",
      goal: "10 customers",
      link: "https://connexglobal.co",
      launchDate: "2026-12-20",
      channels: ["x"],
      contacts: [],
      createdAt: SENT,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("queues each follow up once it is due, and only once", async () => {
    const p = await emailed();
    expect(await queueDueFollowUps(db, ws, day(2))).toBe(0);
    expect(await queueDueFollowUps(db, ws, day(3))).toBe(1);
    expect(await queueDueFollowUps(db, ws, day(3))).toBe(0);
    const [item] = await waiting(p.id);
    expect(item!.payload).toEqual({ kind: "email", to: p.email, toName: p.name, subject: "Re: your launch", body: "One idea for launch day." });
    const [task] = await db.select().from(tasks).where(eq(tasks.id, item!.taskId));
    expect(task!.title).toBe("Follow up 1 to Dana Lee");
  });

  it("sends the approved words in the same thread, then queues the second one", async () => {
    const p = await emailed();
    await queueDueFollowUps(db, ws, day(3));
    const [item] = await waiting(p.id);
    await db.update(actions).set({ payload: { kind: "email", to: p.email, toName: p.name, subject: "Re: your launch", body: "Edited idea." } }).where(eq(actions.id, item!.id));
    const done = await approveAndSend(item!.id, day(3.1));
    expect(done!.status).toBe("executed");
    expect(google.sent).toHaveLength(1);
    expect(google.sent[0]).toMatch(/^thr_1\n/);
    expect(google.sent[0]).toContain("In-Reply-To: <first@mail>");
    expect(google.sent[0]).toContain(Buffer.from("Edited idea.").toString("base64"));
    expect(await fresh(p.id)).toMatchObject({ stage: "sent", followUpsSent: 1 });

    expect(await queueDueFollowUps(db, ws, day(5))).toBe(0);
    expect(await queueDueFollowUps(db, ws, day(7))).toBe(1);
    const [second] = await waiting(p.id);
    expect(second!.payload).toMatchObject({ body: "Should I close this out?" });
    await approveAndSend(second!.id, day(7.1));
    expect(await queueDueFollowUps(db, ws, day(30))).toBe(0);
  });

  it("does not bring back a denied follow up", async () => {
    const p = await emailed();
    await queueDueFollowUps(db, ws, day(3));
    await db.update(actions).set({ status: "rejected" }).where(eq(actions.prospectId, p.id));
    expect(await queueDueFollowUps(db, ws, day(4))).toBe(0);
  });

  it("takes the follow up out of the Queue when they reply", async () => {
    const p = await emailed();
    await queueDueFollowUps(db, ws, day(3));
    await db.insert(inboxMessages).values({
      id: newId("msg"),
      workspaceId: ws.id,
      source: "gmail",
      externalId: newId("ext"),
      fromAddress: p.email,
      fromName: p.name,
      body: "Tell me more",
      status: "new",
      meta: {},
      receivedAt: day(3),
      createdAt: day(3),
    } as typeof inboxMessages.$inferInsert);
    expect(await queueDueFollowUps(db, ws, day(3.2))).toBe(0);
    expect(await waiting(p.id)).toHaveLength(0);
    expect((await fresh(p.id)).stage).toBe("replied");
  });

  it("sends nothing when Gmail shows they answered after it was queued", async () => {
    const p = await emailed();
    await queueDueFollowUps(db, ws, day(3));
    google.answered = [{ id: "x" }];
    const [item] = await waiting(p.id);
    const result = await approveAndSend(item!.id, day(3.1));
    expect(result).toMatchObject({ status: "failed", error: expect.stringMatching(/already replied/) });
    expect(google.sent).toHaveLength(0);
    expect((await fresh(p.id)).stage).toBe("replied");
  });

  it("closes the Queue item when it is sent from Sales or they are moved on, approved ones too", async () => {
    const a = await emailed();
    await queueDueFollowUps(db, ws, day(3));
    await sendFollowUpEmail(db, ws, a, "Sent by hand", day(3.1));
    expect(await waiting(a.id)).toHaveLength(0);

    const b = await emailed({ email: "b@fylla.io" });
    await queueDueFollowUps(db, ws, day(3));
    const [item] = await waiting(b.id);
    await db.update(actions).set({ status: "approved" }).where(eq(actions.id, item!.id));
    await setStage(db, b, "lost", day(3.1));
    expect(await runAction(db, ws, item!.id, { now: day(3.2) })).toBeUndefined();
    expect(google.sent).toHaveLength(1);
  });

  it("skips paused workspaces, stopped launches, do not contact and people messaged by hand", async () => {
    const p = await emailed();
    expect(await queueDueFollowUps(db, { ...ws, paused: true }, day(3))).toBe(0);
    await db.update(launches).set({ status: "done" }).where(eq(launches.id, launchId));
    expect(await queueDueFollowUps(db, ws, day(3))).toBe(0);
    await db.update(launches).set({ status: "active" }).where(eq(launches.id, launchId));
    await db.update(prospects).set({ gmailThreadId: null }).where(eq(prospects.id, p.id));
    expect(await queueDueFollowUps(db, ws, day(3))).toBe(0);
    await db.update(prospects).set({ gmailThreadId: "thr_1" }).where(eq(prospects.id, p.id));
    await db.insert(contacts).values({ id: newId("con"), workspaceId: ws.id, name: p.name, email: p.email, doNotContact: true, createdAt: SENT } as typeof contacts.$inferInsert);
    expect(await queueDueFollowUps(db, ws, day(3))).toBe(0);
  });

  it("runs with the scheduler", async () => {
    google.canRead = false;
    const p = await emailed();
    await runAgent(db, ws, { trigger: "schedule", now: day(3) });
    expect(await waiting(p.id)).toHaveLength(1);
    expect(google.sent).toHaveLength(0);
  });
});
