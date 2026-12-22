import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../integrations/google", async (orig) => ({
  ...(await orig<typeof import("../integrations/google")>()),
  gmailSend: vi.fn(async () => ({ id: "msg_1", threadId: "thr_1" })),
  canReadGmail: () => false,
}));
vi.mock("../integrations/execute", async (orig) => ({
  ...(await orig<typeof import("../integrations/execute")>()),
  googleToken: async () => "token",
}));

import { getDb, type Db } from "../db";
import { actions, launches, prospects, tasks, workspaces, type ProspectRow, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { executeAction } from "../integrations/execute";
import { createWorkspace, upsertConnection } from "../store";
import { deleteProspect, queueEmailTask, saveDraft, sendFirstEmail } from ".";

const NOW = new Date("2026-12-22T10:00:00Z");
let db: Db;
let ws: Workspace;
let launchId: string;

async function person(over: Partial<ProspectRow> = {}): Promise<ProspectRow> {
  const row = {
    id: newId("prs"),
    workspaceId: ws.id,
    launchId,
    name: "Dana Lee",
    email: "dana@fylla.io",
    link: "https://fylla.io",
    channel: "email" as const,
    notes: "",
    research: { fit: "strong" as const, fitReason: "Launching soon.", hook: "Launching next Tuesday", whyNow: "Launch is days away", source: "their page" },
    subject: "your launch next week",
    message: "Hi Dana,\n\nSaw Fylla launches next Tuesday.\n\nWorth a look?\n\nOtto",
    followUps: ["One idea for launch day.", "Should I close this out?"],
    stage: "draft" as const,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
  const [p] = await db.insert(prospects).values(row).returning();
  return p!;
}

async function waiting(prospectId: string) {
  return db.select().from(actions).where(and(eq(actions.prospectId, prospectId), eq(actions.status, "pending")));
}

describe("Sales emails in the Queue", () => {
  beforeAll(async () => {
    db = await getDb();
    ws = await createWorkspace(db, { name: "Ignita", timezone: "Asia/Bangkok" });
    [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "gmail", secrets: { accessToken: "a", refreshToken: "r", scope: "gmail.send" }, connected: true });
    launchId = newId("lch");
    await db.insert(launches).values({
      id: launchId,
      workspaceId: ws.id,
      name: "CONNEX",
      type: "growth",
      product: "Order management for cross border sellers",
      audience: "Thai sellers",
      goal: "10 customers",
      link: "https://connexglobal.co",
      launchDate: "2026-12-20",
      channels: ["x"],
      contacts: [],
      createdAt: NOW,
    });
  });

  it("adds one task and one Queue item that waits for approval", async () => {
    const p = await person();
    expect(await queueEmailTask(db, ws, p, "https://fylla.io/contact", NOW)).toBe(true);
    expect(await queueEmailTask(db, ws, p, "https://fylla.io/contact", NOW)).toBe(false);

    const items = await waiting(p.id);
    expect(items).toHaveLength(1);
    expect(items[0]!.integrationId).toBe("gmail");
    expect(items[0]!.payload).toEqual({ kind: "email", to: "dana@fylla.io", toName: "Dana Lee", subject: p.subject, body: p.message });
    const [task] = await db.select().from(tasks).where(eq(tasks.id, items[0]!.taskId));
    expect(task).toMatchObject({ title: "Email Dana Lee", channel: "gmail", kind: "email", status: "drafted", dueDate: "2026-12-22", dueTime: "17:00" });
    expect(task!.brief).toContain("https://fylla.io/contact");
  });

  it("removes the Queue item when the person is deleted", async () => {
    const p = await person();
    await queueEmailTask(db, ws, p, "", NOW);
    await deleteProspect(db, ws.id, p.id);
    expect(await waiting(p.id)).toHaveLength(0);
  });

  it("puts edits made in Sales into the waiting Queue item", async () => {
    const p = await person();
    await queueEmailTask(db, ws, p, "", NOW);
    await saveDraft(db, p, { subject: "quick idea", message: "Hi Dana, a quick idea for Tuesday.", followUps: [] }, NOW);
    const [item] = await waiting(p.id);
    expect(item!.payload).toMatchObject({ subject: "quick idea", body: "Hi Dana, a quick idea for Tuesday." });
  });

  it("closes the Queue item when the email is sent from Sales", async () => {
    const p = await person();
    await queueEmailTask(db, ws, p, "", NOW);
    await sendFirstEmail(db, ws, p, NOW);
    expect(await waiting(p.id)).toHaveLength(0);
    const [item] = await db.select().from(actions).where(eq(actions.prospectId, p.id));
    expect(item!.status).toBe("executed");
  });

  it("sends an approved Queue item through Sales with the approved words", async () => {
    const p = await person();
    await queueEmailTask(db, ws, p, "", NOW);
    const [item] = await waiting(p.id);
    const approved = { ...item!, status: "executing" as const, payload: { kind: "email" as const, to: p.email, toName: p.name, subject: "approved subject", body: "Hi Dana, approved words." } };

    const result = await executeAction(db, ws, approved);
    expect(result.externalId).toBe("thr_1");
    const [after] = await db.select().from(prospects).where(eq(prospects.id, p.id));
    expect(after).toMatchObject({ stage: "sent", subject: "approved subject", message: "Hi Dana, approved words.", gmailThreadId: "thr_1" });
  });

  it("refuses to send twice", async () => {
    const p = await person({ stage: "sent", sentAt: NOW });
    const [task] = await db
      .insert(tasks)
      .values({ id: newId("tsk"), launchId, offsetDays: 0, dueDate: "2026-12-22", dueTime: "17:00", channel: "gmail", kind: "email", title: "Email Dana Lee", brief: "x", status: "drafted", createdAt: NOW })
      .returning();
    const [item] = await db
      .insert(actions)
      .values({
        id: newId("acn"),
        workspaceId: ws.id,
        launchId,
        taskId: task!.id,
        prospectId: p.id,
        integrationId: "gmail",
        kind: "email",
        payload: { kind: "email", to: p.email, toName: p.name, subject: p.subject, body: p.message },
        status: "executing",
        scheduledFor: NOW,
        createdAt: NOW,
      })
      .returning();
    await expect(executeAction(db, ws, item!)).rejects.toThrow(/already sent/);
  });
});
