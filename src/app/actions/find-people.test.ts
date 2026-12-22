import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { NewProspect } from "@/lib/sales";
import type { FoundPerson } from "@/lib/sales/auto-find";

const added: NewProspect[] = [];
let session: unknown;
let knownSeen: string[] | null = null;

vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => session }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/sales", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sales")>()),
  createProspect: async (_db: unknown, _workspace: unknown, input: NewProspect) => {
    added.push(input);
    return { id: `pro_${added.length}` };
  },
}));
vi.mock("@/lib/sales/auto-find", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sales/auto-find")>()),
  findPeople: async (_workspace: unknown, _launch: unknown, known: string[]): Promise<FoundPerson[]> => {
    knownSeen = known;
    return [
      { name: "Dana", link: "https://www.linkedin.com/in/dana", where: "LinkedIn", why: "Posted about shipping costs to Japan this week.", email: "" },
      { name: "Mai Shop", link: "https://maishop.co.th", where: "Web", why: "Sells Thai coffee online and ships inside Thailand.", email: "hello@maishop.co.th" },
    ];
  },
}));

import { createLaunch } from "@/lib/agent/launches";
import { getDb } from "@/lib/db";
import { createWorkspace, getWorkspaceById } from "@/lib/store";
import { findPeopleAction } from "./sales";

const key = process.env.ANTHROPIC_API_KEY;
let launchId = "";

beforeAll(async () => {
  const db = await getDb();
  const made = await createWorkspace(db, { name: "Find people test", timezone: "UTC" });
  const workspace = (await getWorkspaceById(db, made.id))!;
  const brief = { by: "claude" as const, url: "https://connexglobal.co", readAt: "2026-12-22T00:00:00.000Z", pageTitle: "CONNEX", summary: "Ship overseas orders.", whatItDoes: "Ships orders abroad.", whoItsFor: "Thai sellers.", features: [], pricing: "", callToAction: "", gaps: [] };
  const launch = await createLaunch(
    db,
    workspace,
    { name: "CONNEX", type: "growth", product: "Ship overseas orders", audience: "Thai online sellers", goal: "100 signups", goalTarget: 100, voice: "", link: "https://connexglobal.co", launchDate: "2027-01-15", channels: ["x"], contacts: [] },
    { brief, now: new Date("2026-12-22T12:00:00Z") },
  );
  launchId = launch.id;
  session = { db, workspace, user: { id: "usr_find" } };
});

afterAll(() => {
  process.env.ANTHROPIC_API_KEY = key;
});

describe("Find people for me", () => {
  it("adds the people Claude found to Sales and says how many", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const res = await findPeopleAction(launchId);
    expect(res.error).toBeUndefined();
    expect(res.message).toMatch(/^Added 2 people/);
    expect(knownSeen).toEqual([]);
    expect(added.map((p) => [p.name, p.channel, p.launchId])).toEqual([
      ["Dana", "linkedin", launchId],
      ["Mai Shop", "email", launchId],
    ]);
  });

  it("refuses a launch from another workspace", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    expect(await findPeopleAction("lch_not_yours")).toEqual({ error: "Pick one of your products first." });
  });
});
