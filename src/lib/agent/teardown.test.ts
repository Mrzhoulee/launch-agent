import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { tasks, type Launch, type Workspace } from "../db/schema";
import { createWorkspace } from "../store";
import { createLaunch } from "./launches";
import { addTeardownIdea, cleanIdeas, listTeardowns, readCompetitor, runTeardown, TeardownError } from "./teardown";

vi.mock("./claude", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./claude")>()),
  askStructured: vi.fn(async () => ({
    summary: "Rival launched on Product Hunt with a short demo video.",
    worked: ["A 30 second demo up top", "A founder comment that told the story"],
    borrow: ["Lead with the time saved"],
    gaps: ["No pricing on the page"],
    ideas: [
      { title: "Post a 30 second demo", channel: "x", day: 0, time: "09:00", brief: "Show the plan appearing from a link." },
      { title: "Unknown tool idea", channel: "linkedin", day: 1, time: "10:00", brief: "Dropped because the launch does not use it." },
    ],
  })),
}));

const NOW = new Date("2026-11-01T03:00:00Z");
let db: Db;
let ws: Workspace;
let launch: Launch;

beforeAll(async () => {
  db = await getDb();
  ws = await createWorkspace(db, { name: "Teardown team", timezone: "Asia/Bangkok" });
  launch = await createLaunch(
    db,
    ws,
    {
      name: "Acme",
      type: "product",
      product: "A dashboard that explains why revenue moved",
      audience: "B2B SaaS founders",
      goal: "200 signups",
      goalTarget: 200,
      voice: "",
      link: "",
      launchDate: "2027-03-14",
      channels: ["gmail", "x"],
      contacts: [],
    },
    { now: NOW },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.startsWith("https://publish.twitter.com/oembed")) {
        return new Response(JSON.stringify({ author_name: "Rival", html: '<blockquote><p>We launched today! <a href="https://t.co/x">rival.app</a></p></blockquote>' }));
      }
      if (u.startsWith("https://hn.algolia.com/api/v1/items/42")) {
        return new Response(
          JSON.stringify({
            id: 42,
            title: "Show HN: Rival",
            url: "https://rival.app",
            text: null,
            author: "maker",
            created_at: "2027-01-01T00:00:00Z",
            parent_id: null,
            children: [{ id: 43, title: null, url: null, text: "<p>Love it</p>", author: "pat", created_at: "2027-01-01T01:00:00Z", parent_id: 42, children: [] }],
          }),
        );
      }
      return new Response("not found", { status: 404 });
    }),
  );
});

describe("competitor teardown", () => {
  it("reads X posts through X's public embed", async () => {
    const src = await readCompetitor("https://x.com/rival/status/123");
    expect(src.title).toBe("Post by Rival on X");
    expect(src.text).toContain("We launched today!");
  });

  it("reads Hacker News threads with their comments", async () => {
    const src = await readCompetitor("https://news.ycombinator.com/item?id=42");
    expect(src.title).toBe("Show HN: Rival");
    expect(src.text).toContain("pat: Love it");
  });

  it("refuses links that are not web pages", async () => {
    await expect(readCompetitor("ftp://rival.app")).rejects.toBeInstanceOf(TeardownError);
    await expect(readCompetitor("not a link")).rejects.toBeInstanceOf(TeardownError);
  });

  it("keeps only ideas that fit the launch", () => {
    const ideas = cleanIdeas(launch, "2027-03-12", [
      { title: "Good", channel: "x", day: 0, time: "09:00", brief: "Fine." },
      { title: "Past", channel: "x", day: -5, time: "09:00", brief: "Before today." },
      { title: "Other tool", channel: "linkedin", day: 0, time: "09:00", brief: "Not used." },
      { title: "Bad time", channel: "gmail", day: 40, time: "9am", brief: "Clamped." },
    ]);
    expect(ideas.map((i) => i.title)).toEqual(["Good", "Bad time"]);
    expect(ideas[1]).toMatchObject({ day: 14, time: "10:00", kind: "email" });
  });

  it("saves the teardown and adds an idea to the plan once", async () => {
    const t = await runTeardown(db, ws, launch, "https://x.com/rival/status/123");
    expect(t.result.ideas.map((i) => i.title)).toEqual(["Post a 30 second demo"]);
    expect((await listTeardowns(db, launch.id))[0]?.id).toBe(t.id);

    await addTeardownIdea(db, ws, launch, t.id, 0);
    await addTeardownIdea(db, ws, launch, t.id, 0);
    const added = (await db.select().from(tasks).where(eq(tasks.launchId, launch.id))).filter((x) => x.title === "Post a 30 second demo");
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ channel: "x", dueDate: "2027-03-14", dueTime: "09:00" });
    expect((await listTeardowns(db, launch.id))[0]?.result.ideas[0]?.addedTaskId).toBe(added[0]!.id);
  });
});
