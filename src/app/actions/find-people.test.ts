import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewProspect } from "@/lib/sales";
import type { FindOptions, FindResult, FoundPerson } from "@/lib/sales/auto-find";
import type { SourceReport } from "@/lib/sales/sources";

const added: NewProspect[] = [];
let session: unknown;
let knownSeen: string[] | null = null;
let targetSeen: unknown;
let sourcesSeen: string[] = [];
let answer: Partial<FindResult> = {};
let pasteSeen = "";
const dana: FoundPerson = { name: "Dana", link: "https://www.linkedin.com/in/dana", where: "LinkedIn", why: "Posted about shipping costs to Japan this week.", email: "" };
const mai: FoundPerson = { name: "Mai Shop", link: "https://maishop.co.th", where: "Web", why: "Sells Thai coffee online and ships inside Thailand.", email: "hello@maishop.co.th" };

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
  findPeople: async (_workspace: unknown, launch: { salesTarget: unknown }, known: string[], opts: FindOptions): Promise<FindResult> => {
    knownSeen = known;
    targetSeen = launch.salesTarget;
    sourcesSeen = (opts.searchers ?? []).map((s) => s.source);
    return { people: [dana, mai], seeking: "businesses", reports: [], searches: [], webFailed: false, ...answer };
  },
  findInPaste: async (_workspace: unknown, _launch: unknown, text: string): Promise<FoundPerson[]> => {
    pasteSeen = text;
    return [{ ...dana, person: true }];
  },
}));

import { createLaunch } from "@/lib/agent/launches";
import { getDb } from "@/lib/db";
import { createWorkspace, getWorkspaceById } from "@/lib/store";
import { launches, prospects } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { findInPasteAction, findPeopleAction, wrongPersonAction } from "./sales";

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

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  added.length = 0;
  answer = {};
});

const saved = async () => {
  const db = await getDb();
  return (await db.select().from(launches).where(eq(launches.id, launchId)))[0]!;
};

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

  it("reads the free networks with no keys, and remembers who the founder is looking for", async () => {
    await findPeopleAction(launchId, { looking: "people", who: "Sleeps through three alarms" });
    expect(sourcesSeen).toEqual(["mastodon", "hacker_news"]);
    expect(targetSeen).toEqual({ looking: "people", who: "Sleeps through three alarms", wrong: [] });
    expect((await saved()).salesTarget).toEqual(targetSeen);
  });

  it("says what was read, and does not look for emails of private people", async () => {
    const read = (source: SourceReport["source"], n: number, failed = false): SourceReport => ({ source, read: n, failed });
    answer = { people: [{ ...dana, person: true, unopened: true }], seeking: "people", reports: [read("hacker_news", 12), read("facebook_groups", 5), read("quora", 0), read("pantip", 0), read("bluesky", 0, true)] };
    const res = await findPeopleAction(launchId);
    expect(res.emails).toBe(false);
    expect(res.message).toBe("Added 1 person to Sales with first messages written. Read 17 posts on Hacker News and Facebook groups, and searched the web. Nobody new on Quora and Pantip. Bluesky did not answer this time. Answer each one where they posted. 1 is on a site Ignita cannot open, so read the post before you write.");
    expect(added[0]!.emailSearch).toBe("skip");
  });

  it("adds nobody rather than guessing, and leaves ready searches to open", async () => {
    const search = { where: "facebook_groups" as const, title: "Groups for heavy sleepers", why: "", query: "heavy sleepers", url: "https://www.facebook.com/search/groups?q=heavy%20sleepers" };
    answer = { people: [], reports: [{ source: "hacker_news", read: 12, failed: false }], searches: [search] };
    const res = await findPeopleAction(launchId);
    expect(res.error).toMatch(/^Nobody new clearly needs it today, so nobody was added\. Read 12 posts on Hacker News/);
    expect(added).toEqual([]);
    expect((await saved()).salesSearches).toEqual([search]);
  });

  it("finds people in pasted text and asks for more when there is too little", async () => {
    expect((await findInPasteAction(launchId, "too short")).error).toMatch(/^Paste a few posts/);
    const res = await findInPasteAction(launchId, `  ${"I sleep through every alarm. ".repeat(5)}`);
    expect(res.message).toBe("Added 1 person from what you pasted, with first messages written.");
    expect(pasteSeen).toMatch(/^I sleep/);
  });

  it("learns from a wrong person and never brings them back", async () => {
    const { db, workspace } = session as { db: Awaited<ReturnType<typeof getDb>>; workspace: { id: string } };
    const at = new Date();
    const row = { workspaceId: workspace.id, launchId, name: "Hotel", email: "", channel: "other" as const, notes: "", research: { fit: "some" as const, fitReason: "A hotel with wake up calls.", hook: "", whyNow: "", source: "their page" }, subject: "", message: "Hi", followUps: ["", ""], createdAt: at, updatedAt: at };
    await db.insert(prospects).values([
      { ...row, id: "pro_wrong", link: "https://hotel.example/wake" },
      { ...row, id: "pro_sent", link: "https://sent.example/a", stage: "sent" },
    ]);
    expect(await wrongPersonAction("pro_wrong", "nonsense")).toEqual({ error: "Pick what was wrong." });
    expect(await wrongPersonAction("pro_wrong", "business")).toEqual({});
    expect((await wrongPersonAction("pro_sent", "business")).error).toMatch(/Not now/);
    expect((await db.select().from(prospects).where(eq(prospects.id, "pro_wrong"))).length).toBe(0);
    expect((await saved()).salesTarget?.wrong).toEqual([{ link: "https://hotel.example/wake", about: "A hotel with wake up calls.", reason: "business" }]);
    await findPeopleAction(launchId);
    expect(knownSeen).toContain("https://hotel.example/wake");
  });
});
