import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { launches, prospects, type Launch, type Workspace } from "../db/schema";
import { newId } from "../ids";
import type { Page } from "../page-reader";
import { createWorkspace } from "../store";
import { createProspect, SalesError } from ".";
import { findPeopleFor, keepReal, parsePeople, urlKey, type SearchRun } from "./people";

const NOW = new Date("2026-12-19T03:00:00Z");

const written = {
  firstName: "Maya",
  fit: "strong" as const,
  fitReason: "She is launching soon and doing outreach by hand.",
  hook: "Her post about writing 40 cold DMs by hand",
  whyNow: "She launches next week",
  subject: "",
  message: "Maya, 40 cold DMs by hand before launch is brutal. Want me to show you 3 people Ignita would message for you?",
  followUp1: "Happy to run it on your product if useful.",
  followUp2: "Should I close this out?",
};

const reads: string[] = [];
const salesDeps = {
  now: NOW,
  ask: (async () => written) as never,
  read: async (link: string): Promise<Page> => {
    reads.push(link);
    return { url: link, title: "Ask HN", description: "", text: "Ask HN: how do you find your first users without spending all day on outreach?" };
  },
};

const LINKEDIN = "https://www.linkedin.com/posts/maya-chen_launch-outreach-activity-7400000000000000000-AbCd";
const MADE_UP = "https://www.linkedin.com/posts/someone-invented_activity-1";
const HN = "https://news.ycombinator.com/item?id=46000001";
const OLD_REDDIT = "https://www.reddit.com/r/SaaS/comments/abc123/how_do_i_get_first_users/";
const TWEET = "https://twitter.com/samdev/status/2001234567890";

const answer = (people: object[]) => `Here is who I found.\n<people>\n\`\`\`json\n${JSON.stringify({ people })}\n\`\`\`\n</people>`;

const person = (name: string, url: string) => ({
  name,
  url,
  posted: "Dec 17, 2026",
  said: `${name} wrote that finding first users by hand is eating all their time before launch.`,
  why: "Launching soon with no time for outreach.",
});

describe("parsePeople", () => {
  it("reads the JSON between the tags, even inside a code fence, and drops broken entries", () => {
    const text = answer([person("Maya Chen", LINKEDIN), { name: "No link" }, person("Sam", TWEET)]);
    expect(parsePeople(text).map((p) => p.name)).toEqual(["Maya Chen", "Sam"]);
  });

  it("gives nothing for an answer that is not JSON", () => {
    expect(parsePeople("<people>sorry, nothing</people>")).toEqual([]);
    expect(parsePeople("")).toEqual([]);
  });
});

describe("keepReal", () => {
  it("matches an address however it was written", () => {
    expect(urlKey("https://www.linkedin.com/posts/abc_x-1/")).toBe(urlKey("https://linkedin.com/posts/abc_x-1"));
    expect(urlKey("https://twitter.com/samdev/status/1")).toBe(urlKey("https://x.com/samdev/status/1"));
    expect(urlKey("https://x.com/samdev/status/1?s=20&t=abc")).toBe(urlKey("https://x.com/samdev/status/1"));
    expect(urlKey("https://news.ycombinator.com/item?id=1")).not.toBe(urlKey("https://news.ycombinator.com/item?id=2"));
    expect(urlKey("not a link")).toBeNull();
  });

  it("keeps only fresh people whose post came back from a search and who are not in Sales yet", () => {
    const results: SearchRun["results"] = [
      { url: LINKEDIN.replace("www.", ""), pageAge: "December 17, 2026" },
      { url: OLD_REDDIT, pageAge: "March 2, 2026" },
      { url: "https://x.com/samdev/status/2001234567890", pageAge: null },
      { url: HN, pageAge: "2 days ago" },
    ];
    const kept = keepReal(
      [person("Maya Chen", LINKEDIN), person("Made Up", MADE_UP), person("Old Post", OLD_REDDIT), person("Sam", TWEET), person("Already Added", HN)],
      results,
      [HN],
      { now: NOW },
    );
    expect(kept.map((p) => [p.name, p.where, p.channel])).toEqual([
      ["Maya Chen", "linkedin", "linkedin"],
      ["Sam", "x", "x"],
    ]);
  });

  it("stops at the limit", () => {
    const urls = [1, 2, 3, 4, 5, 6, 7].map((n) => `https://news.ycombinator.com/item?id=${n}`);
    const kept = keepReal(
      urls.map((u, i) => person(`Person ${i}`, u)),
      urls.map((url) => ({ url, pageAge: null })),
      [],
      { now: NOW, max: 5 },
    );
    expect(kept).toHaveLength(5);
    expect(kept[0]!.channel).toBe("other");
  });
});

describe("findPeopleFor", () => {
  let db: Db;
  let ws: Workspace;
  let launch: Launch;

  beforeAll(async () => {
    db = await getDb();
    ws = await createWorkspace(db, { name: "Ignita", timezone: "Asia/Bangkok" });
    const [row] = await db
      .insert(launches)
      .values({
        id: newId("lch"),
        workspaceId: ws.id,
        name: "Ignita",
        type: "product",
        product: "Claude finds people who need your product and writes the first message",
        audience: "Founders launching soon",
        goal: "10 users",
        link: "https://www.ignita.dev",
        launchDate: "2026-12-21",
        channels: ["x"],
        contacts: [],
        createdAt: NOW,
      })
      .returning();
    launch = row!;
  });

  const search = (people: object[], results: SearchRun["results"]) => async () => ({ text: answer(people), results });
  const add: typeof createProspect = (d, w, input) => createProspect(d, w, input, salesDeps);

  it("adds the real people to Sales with their post as notes, and leaves out made up ones", async () => {
    const { added, failed } = await findPeopleFor(db, ws, launch, {
      now: NOW,
      add,
      search: search([person("Maya Chen", LINKEDIN), person("Made Up", MADE_UP), person("Hacker", HN)], [
        { url: LINKEDIN, pageAge: "December 17, 2026" },
        { url: HN, pageAge: null },
      ]),
    });
    expect(failed).toBe(0);
    const rows = await db.select().from(prospects).where(eq(prospects.workspaceId, ws.id));
    expect(rows.map((r) => [r.name, r.channel, r.stage]).sort()).toEqual([
      ["Hacker", "other", "draft"],
      ["Maya Chen", "linkedin", "draft"],
    ]);
    expect(added).toHaveLength(2);
    const maya = rows.find((r) => r.name === "Maya Chen")!;
    expect(maya.notes).toContain("Ignita found this post on LinkedIn, posted Dec 17, 2026.");
    expect(maya.notes).toContain(LINKEDIN);
    expect(maya.message).toBe(written.message);
    // LinkedIn needs a login, so only the Hacker News page is read.
    expect(reads).toEqual([HN]);
  });

  it("does not add the same people twice", async () => {
    await expect(
      findPeopleFor(db, ws, launch, {
        now: NOW,
        add,
        search: search([person("Maya Chen", LINKEDIN)], [{ url: LINKEDIN, pageAge: null }]),
      }),
    ).rejects.toThrow(SalesError);
  });

  it("says so when the search found nobody", async () => {
    await expect(findPeopleFor(db, ws, launch, { now: NOW, add, search: search([], []) })).rejects.toThrow(/did not find anyone/);
  });
});
