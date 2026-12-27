import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewProspect } from "@/lib/sales";
import type { FoundCreator } from "@/lib/sales/creators";

const added: Array<{ input: NewProspect; at: number }> = [];
let session: unknown;
let result: { creators: FoundCreator[]; skipped: number } = { creators: [], skipped: 0 };

vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => session }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/sales", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sales")>()),
  createProspect: async (_db: unknown, _workspace: unknown, input: NewProspect, deps: { now: Date }) => {
    added.push({ input, at: deps.now.getTime() });
    return { id: `pro_${added.length}` };
  },
}));
vi.mock("@/lib/sales/creators", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sales/creators")>()),
  findCreators: async () => result,
}));

import { createLaunch } from "@/lib/agent/launches";
import { getDb } from "@/lib/db";
import { createWorkspace, getWorkspaceById } from "@/lib/store";
import { findCreatorsAction } from "./sales";

const key = process.env.ANTHROPIC_API_KEY;
let launchId = "";

beforeAll(async () => {
  const db = await getDb();
  const made = await createWorkspace(db, { name: "Find creators test", timezone: "UTC" });
  const workspace = (await getWorkspaceById(db, made.id))!;
  const launch = await createLaunch(
    db,
    workspace,
    { name: "CONNEX", type: "growth", product: "Ship overseas orders", audience: "Thai online sellers", goal: "100 signups", goalTarget: 100, voice: "", link: "", launchDate: "2027-01-15", channels: ["x"], contacts: [] },
    { now: new Date("2026-12-22T12:00:00Z") },
  );
  launchId = launch.id;
  session = { db, workspace, user: { id: "usr_find" } };
  process.env.ANTHROPIC_API_KEY = "test-key";
});

afterAll(() => {
  process.env.ANTHROPIC_API_KEY = key;
});

beforeEach(() => {
  added.length = 0;
});

describe("Find creators", () => {
  it("adds them to Sales as creators, best first, and says what was checked", async () => {
    result = {
      creators: [
        { name: "Mia", link: "https://www.youtube.com/@mia", where: "YouTube", why: "Posts weekly build videos.", email: "", followers: 14_300 },
        { name: "Leo", link: "https://x.com/leo", where: "X", why: "Shares revenue every month.", email: "leo@leo.example.com", followers: null },
      ],
      skipped: 5,
    };
    const res = await findCreatorsAction(launchId);
    expect(res).toEqual({
      message: "Added 2 creators to Sales with a first message for each. 1 has a confirmed audience size, so check the other before you pay. Skipped 5 that were too small, too big or gone.",
    });
    expect(added.map(({ input }) => [input.name, input.channel, input.kind, input.followers])).toEqual([
      ["Mia", "other", "creator", 14_300],
      ["Leo", "email", "creator", null],
    ]);
    // The Sales list shows the newest first, so the best one gets the latest time.
    expect(added[0]!.at).toBeGreaterThan(added[1]!.at);
  });

  it("says so when nobody was worth paying", async () => {
    result = { creators: [], skipped: 6 };
    expect(await findCreatorsAction(launchId)).toEqual({ error: "Claude found 6 creators, but all of them were too small, too big or gone. Try again for new ones." });
    result = { creators: [], skipped: 0 };
    expect(await findCreatorsAction(launchId)).toEqual({ error: "Claude did not find any new creators who fit this time. Try again later." });
  });

  it("refuses a launch from another workspace", async () => {
    expect(await findCreatorsAction("lch_not_yours")).toEqual({ error: "Pick one of your products first." });
  });
});
