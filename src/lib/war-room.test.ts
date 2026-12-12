import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createLaunch } from "./agent/launches";
import { getDb, type Db } from "./db";
import { inboxMessages, type Launch, type Workspace } from "./db/schema";
import { createWorkspace } from "./store";
import { platformOf, refreshWatches, warRoom, watchThread, WatchError } from "./war-room";

let db: Db;
let ws: Workspace;
let launch: Launch;
let fetches = 0;

const thread = {
  id: 900,
  title: "Show HN: Acme",
  url: "https://acme.dev",
  text: null,
  author: "acmeteam",
  created_at: "2026-11-14T02:00:00Z",
  parent_id: null,
  children: [
    {
      id: 901,
      title: null,
      url: null,
      text: "<p>How is this different from Notion?</p>",
      author: "pat",
      created_at: "2026-11-14T02:10:00Z",
      parent_id: 900,
      children: [{ id: 902, title: null, url: null, text: "Great question", author: "acmeteam", created_at: "2026-11-14T02:20:00Z", parent_id: 901, children: [] }],
    },
    { id: 903, title: null, url: null, text: null, author: null, created_at: "2026-11-14T02:30:00Z", parent_id: 900, children: [] },
  ],
};

beforeAll(async () => {
  db = await getDb();
  ws = await createWorkspace(db, { name: "War room team", timezone: "Asia/Bangkok" });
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
      launchDate: "2026-11-14",
      channels: ["gmail", "x", "hacker_news"],
      contacts: [],
    },
    { now: new Date("2026-11-01T03:00:00Z") },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url) === "https://hn.algolia.com/api/v1/items/900") {
        fetches++;
        return new Response(JSON.stringify(thread));
      }
      return new Response("not found", { status: 404 });
    }),
  );
});

describe("war room", () => {
  it("knows which platform a link is on", () => {
    expect(platformOf("https://news.ycombinator.com/item?id=1")).toBe("hacker_news");
    expect(platformOf("https://www.producthunt.com/products/acme")).toBe("product_hunt");
    expect(platformOf("https://old.reddit.com/r/SaaS/comments/abc")).toBe("reddit");
    expect(platformOf("https://x.com/acme/status/1")).toBe("x");
    expect(platformOf("https://acme.dev")).toBe("other");
  });

  it("needs the thread link for Hacker News and no duplicates", async () => {
    await expect(watchThread(db, ws, launch, "https://news.ycombinator.com/news")).rejects.toBeInstanceOf(WatchError);
    await watchThread(db, ws, launch, "https://news.ycombinator.com/item?id=900", "@acmeteam");
    await expect(watchThread(db, ws, launch, "https://news.ycombinator.com/item?id=900")).rejects.toThrow("already watching");
  });

  it("brings new Hacker News comments into the inbox, skipping the team's own", async () => {
    const now = new Date("2026-11-14T03:00:00Z");
    expect(await refreshWatches(db, ws, launch, { now })).toBe(1);
    const rows = await db.select().from(inboxMessages).where(eq(inboxMessages.workspaceId, ws.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fromName: "pat", launchId: launch.id, source: "manual", externalId: "hn:901" });
    expect(rows[0]!.meta).toEqual({ kind: "manual", platform: "Hacker News", url: "https://news.ycombinator.com/item?id=901" });

    // Checked a minute ago: no new request. Forced: no duplicates.
    const before = fetches;
    expect(await refreshWatches(db, ws, launch, { now: new Date(now.getTime() + 60_000) })).toBe(0);
    expect(fetches).toBe(before);
    expect(await refreshWatches(db, ws, launch, { now, force: true })).toBe(0);
  });

  it("shows launch day and the comments that need an answer", async () => {
    const room = await warRoom(db, ws, launch, new Date("2026-11-14T05:00:00Z"));
    expect(room.day).toBe(0);
    expect(room.conversations.map((m) => m.fromName)).toEqual(["pat"]);
    expect(room.watches).toHaveLength(1);
  });
});
