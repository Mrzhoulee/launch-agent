import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

let session: unknown;
const runs: string[] = [];

vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => session }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/sales/emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sales/emails")>()),
  runEmailSearch: async (_db: unknown, workspace: { id: string }) => {
    runs.push(workspace.id);
    return { found: 2, none: 1, failed: 0, left: 3 };
  },
}));

import { getDb } from "@/lib/db";
import { prospects } from "@/lib/db/schema";
import { newId } from "@/lib/ids";
import { createWorkspace, getWorkspaceById } from "@/lib/store";
import { findEmailsAction } from "./sales";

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
});
