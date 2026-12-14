import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signUp } from "./accounts";
import { createLaunch } from "./agent/launches";
import { getDb, type Db } from "./db";
import { presence, type User, type Workspace } from "./db/schema";
import { ONLINE_WINDOW_MS, onlineNow, pageLabel, parseCheckIn, pruneClosedTabs, recordCheckIn, removeTab } from "./presence";
import { logActivity } from "./store";

const NOW = new Date("2026-12-14T06:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const TAB_A = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TAB_B = "22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let db: Db;
let mia: { user: User; workspace: Workspace };
let leo: { user: User; workspace: Workspace };

beforeAll(async () => {
  db = await getDb();
  mia = await signUp(db, { name: "Mia", email: "mia@example.com", company: "Acme", password: "a long password", timezone: "UTC" });
  leo = await signUp(db, { name: "Leo", email: "leo@example.com", company: "Globex", password: "a long password", timezone: "UTC" });
});

beforeEach(async () => {
  await db.delete(presence);
});

describe("parseCheckIn", () => {
  it("accepts a check in and a goodbye", () => {
    expect(parseCheckIn({ tabId: TAB_A, path: "/app/inbox", title: "Inbox | Ignita", visible: true })).toEqual({
      tabId: TAB_A,
      path: "/app/inbox",
      title: "Inbox | Ignita",
      visible: true,
    });
    expect(parseCheckIn({ tabId: TAB_A, gone: true })).toEqual({ tabId: TAB_A, gone: true });
  });

  it("refuses anything else", () => {
    expect(parseCheckIn(null)).toBeNull();
    expect(parseCheckIn({ tabId: "x", path: "/app", visible: true })).toBeNull();
    expect(parseCheckIn({ tabId: TAB_A, path: "https://evil.example", visible: true })).toBeNull();
    expect(parseCheckIn({ tabId: TAB_A, path: "/app" })).toBeNull();
    expect(parseCheckIn({ tabId: TAB_A, path: "/app", title: "x".repeat(201), visible: true })).toBeNull();
  });
});

describe("pageLabel", () => {
  it("drops the site name and falls back to the path", () => {
    expect(pageLabel("Prep kit | Ignita", "/app/launches/l1/prep")).toBe("Prep kit");
    expect(pageLabel("", "/app/inbox")).toBe("/app/inbox");
  });
});

describe("online now", () => {
  it("lists each person once with every open tab, the launch they are on and their last action", async () => {
    const launch = await createLaunch(
      db,
      mia.workspace,
      {
        name: "Acme launch",
        type: "product",
        product: "A dashboard",
        audience: "Founders",
        goal: "100 sign ups",
        goalTarget: 100,
        voice: "",
        link: "",
        launchDate: "2026-12-21",
        channels: [],
        contacts: [],
      },
      { now: NOW, plan: false },
    );
    await logActivity(db, { workspaceId: mia.workspace.id, userId: mia.user.id, message: "Mia connected Gmail." });

    await recordCheckIn(db, mia.user.id, mia.workspace.id, { tabId: TAB_A, path: `/app/launches/${launch.id}/prep`, title: "Prep kit | Ignita", visible: true }, ago(30_000));
    await recordCheckIn(db, mia.user.id, mia.workspace.id, { tabId: TAB_B, path: "/app/inbox", title: "Inbox | Ignita", visible: false }, ago(10_000));

    const people = await onlineNow(db, NOW);
    expect(people).toHaveLength(1);
    expect(people[0]!).toMatchObject({ name: "Mia", email: "mia@example.com", workspace: "Acme" });
    expect(people[0]!.lastAction?.message).toBe("Mia connected Gmail.");
    expect(people[0]!.tabs.map((t) => [t.page, t.launch, t.visible])).toEqual([
      ["Inbox", null, false],
      ["Prep kit", "Acme launch", true],
    ]);
  });

  it("updates a tab in place and puts people looking at Ignita first", async () => {
    await recordCheckIn(db, leo.user.id, leo.workspace.id, { tabId: TAB_A, path: "/app", title: "Queue | Ignita", visible: false }, ago(5_000));
    await recordCheckIn(db, mia.user.id, mia.workspace.id, { tabId: TAB_A, path: "/app", title: "Queue | Ignita", visible: false }, ago(60_000));
    await recordCheckIn(db, mia.user.id, mia.workspace.id, { tabId: TAB_A, path: "/app/tools", title: "Tools | Ignita", visible: true }, ago(20_000));

    const people = await onlineNow(db, NOW);
    expect(people.map((p) => p.name)).toEqual(["Mia", "Leo"]);
    expect(people[0]!.tabs).toHaveLength(1);
    expect(people[0]!.tabs[0]!.page).toBe("Tools");
  });

  it("drops tabs that stopped checking in or said goodbye", async () => {
    await recordCheckIn(db, mia.user.id, mia.workspace.id, { tabId: TAB_A, path: "/app", title: "", visible: true }, ago(ONLINE_WINDOW_MS + 1_000));
    await recordCheckIn(db, leo.user.id, leo.workspace.id, { tabId: TAB_B, path: "/app", title: "", visible: true }, ago(1_000));
    expect((await onlineNow(db, NOW)).map((p) => p.name)).toEqual(["Leo"]);

    // Leo's tab id means nothing for Mia's rows, and the reverse.
    await removeTab(db, mia.user.id, TAB_B);
    expect((await onlineNow(db, NOW)).map((p) => p.name)).toEqual(["Leo"]);
    await removeTab(db, leo.user.id, TAB_B);
    expect(await onlineNow(db, NOW)).toEqual([]);

    await pruneClosedTabs(db, NOW);
    expect(await db.select().from(presence)).toEqual([]);
  });
});
