import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

let session: unknown;
const runs: string[] = [];

vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => session }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/sales", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/sales")>();
  return {
    ...real,
    // Adds the person the way the real flow would, without asking Claude for the opener.
    createProspect: async (db: import("@/lib/db").Db, workspace: { id: string }, input: { name: string; link: string; channel: string }) => {
      const now = new Date();
      const [row] = await db
        .insert((await import("@/lib/db/schema")).prospects)
        .values({
          id: `prs_added_${Math.random().toString(36).slice(2, 8)}`,
          workspaceId: workspace.id,
          name: input.name,
          link: input.link,
          channel: input.channel as "other",
          research: { fit: "strong", fitReason: "", hook: "", whyNow: "", source: "" },
          message: "Hi",
          followUps: ["", ""],
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return row;
    },
  };
});
let added: { prospect: Record<string, unknown>; queued: boolean } = { prospect: {}, queued: false };
vi.mock("@/lib/sales/emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sales/emails")>()),
  runEmailSearch: async (_db: unknown, workspace: { id: string }) => {
    runs.push(workspace.id);
    return { found: 2, none: 1, failed: 0, left: 3 };
  },
  addPerson: async () => added,
}));

import { getDb } from "@/lib/db";
import { prospects } from "@/lib/db/schema";
import { newId } from "@/lib/ids";
import { createWorkspace, getWorkspaceById } from "@/lib/store";
import { addProspectAction, findEmailsAction } from "./sales";

const key = process.env.ANTHROPIC_API_KEY;
let personId = "";

beforeAll(async () => {
  const db = await getDb();
  const made = await createWorkspace(db, { name: "Find emails test", timezone: "UTC" });
  const workspace = (await getWorkspaceById(db, made.id))!;
  personId = newId("prs");
  const now = new Date();
  await db.insert(prospects).values({
    id: personId,
    workspaceId: workspace.id,
    name: "Thai Shop",
    link: "https://thaishop.com",
    channel: "other",
    research: { fit: "some", fitReason: "", hook: "", whyNow: "", source: "" },
    message: "Hi",
    followUps: ["", ""],
    createdAt: now,
    updatedAt: now,
  });
  session = { db, workspace, user: { id: "usr_emails" } };
});

afterAll(() => {
  process.env.ANTHROPIC_API_KEY = key;
});

describe("Find emails", () => {
  it("queues everyone in To send, searches and says what happened", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const res = await findEmailsAction();
    expect(res).toEqual({ message: "Found 2 emails. Each one is in your Queue to approve. No public email for 1. Still looking for 3, Ignita keeps going in the background." });
    expect(runs).toHaveLength(1);
    const db = await getDb();
    const [p] = await db.select().from(prospects).where(eq(prospects.id, personId));
    expect(p!.emailSearch).toBe("queued");
  });

  it("says so when Claude is off", async () => {
    process.env.ANTHROPIC_API_KEY = "";
    const res = await findEmailsAction();
    expect(res.error).toBeTruthy();
  });

  it("adds someone in one step and says where their email went", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    added = { prospect: { name: "Kanom Kiln", email: "admin@ignita.dev", channel: "email", link: "https://ignita.dev/demo/kanom-kiln", research: { fit: "strong" } }, queued: true };
    expect(await addProspectAction({ launchId: "", name: "", email: "", link: "ignita.dev/demo/kanom-kiln", notes: "" })).toEqual({
      message: "Added Kanom Kiln. The email to admin@ignita.dev is in your Queue to approve.",
    });

    added = { prospect: { name: "Dana", email: "", channel: "x", link: "https://x.com/dana", research: { fit: "weak" } }, queued: false };
    expect(await addProspectAction({ launchId: "", name: "Dana", email: "", link: "x.com/dana", notes: "Posted about her launch." })).toEqual({
      message: "Added Dana. No public email found, so the message is ready to send as an X DM. Claude thinks they are a weak fit, so read why first.",
    });
  });
});
