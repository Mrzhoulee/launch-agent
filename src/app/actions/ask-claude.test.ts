import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({ session: null as unknown, refreshed: [] as string[], fail: null as Error | null }));
vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => current.session }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => void current.refreshed.push(path) }));
vi.mock("@/lib/agent/manager", () => ({
  askManager: async () => {
    throw current.fail;
  },
}));

import { signUp } from "@/lib/accounts";
import { LimitError } from "@/lib/billing/usage";
import { getDb } from "@/lib/db";
import { workspaces } from "@/lib/db/schema";
import { askClaudeAction } from "./workspace";

beforeAll(async () => {
  const db = await getDb();
  const { user, workspace } = await signUp(db, { name: "Mia", email: "mia.ask@example.com", company: "Acme", password: "a long password", timezone: "UTC" });
  const [row] = await db.select().from(workspaces).where(eq(workspaces.id, workspace.id));
  current.session = { db, user, workspace: row, role: "owner" };
});

beforeEach(() => {
  current.refreshed = [];
});

describe("askClaudeAction", () => {
  it("refreshes the page when the actions run out halfway, so the upgrade banner shows right away", async () => {
    current.fail = new LimitError("You have used all 10 Claude actions.");
    expect(await askClaudeAction("Plan my launch")).toEqual({ error: "You have used all 10 Claude actions." });
    expect(current.refreshed).toContain("/app");
  });
});
