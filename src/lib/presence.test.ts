import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signUp, startSession } from "./accounts";
import { createLaunch } from "./agent/launches";
import { getDb, type Db } from "./db";
import { activity, claudeMessages, pageVisits, presence, users, type User, type Workspace } from "./db/schema";
import {
  firstPageVisit,
  historySince,
  historyStart,
  ONLINE_WINDOW_MS,
  onlineNow,
  onlineStretches,
  pageLabel,
  parseCheckIn,
  pruneClosedTabs,
  recordCheckIn,
  removeTab,
} from "./presence";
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
  await db.delete(pageVisits);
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

describe("page history", () => {
  const visits = async () => (await db.select().from(pageVisits).orderBy(pageVisits.startedAt)).map((v) => [v.path, v.startedAt, v.lastSeenAt]);

  it("keeps one visit while a tab stays on a page, and starts a new one when the page changes or the tab went quiet", async () => {
    const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
    const checkIn = (path: string, when: Date) =>
      recordCheckIn(db, mia.user.id, mia.workspace.id, { tabId: TAB_A, path, title: "", visible: true }, when);

    await checkIn("/app/inbox", at(0));
    await checkIn("/app/inbox", at(1));
    await checkIn("/app/inbox", at(2));
    await checkIn("/app/tools", at(3));
    // The laptop slept for an hour on the same page.
    await checkIn("/app/tools", at(63));
    await removeTab(db, mia.user.id, TAB_A, at(63.5));

    expect(await visits()).toEqual([
      ["/app/inbox", at(0), at(2)],
      ["/app/tools", at(3), at(3)],
      ["/app/tools", at(63), at(63.5)],
    ]);
    expect(await firstPageVisit(db)).toEqual(at(2));
  });

  it("joins visits that are close together into one stretch online", () => {
    const t = (min: number) => new Date(NOW.getTime() + min * 60_000);
    expect(
      onlineStretches([
        { page: "Tools", startedAt: t(3), lastSeenAt: t(10) },
        { page: "Inbox", startedAt: t(0), lastSeenAt: t(2) },
        { page: "Inbox", startedAt: t(11), lastSeenAt: t(12) },
        { page: "Billing", startedAt: t(40), lastSeenAt: t(41) },
      ]),
    ).toEqual([
      { from: t(0), to: t(12), pages: ["Inbox", "Tools"] },
      { from: t(40), to: t(41), pages: ["Billing"] },
    ]);
  });

  it("starts at 7:00 today in the timezone, or 7:00 yesterday before 7:00", () => {
    expect(historyStart(new Date("2026-12-14T06:00:00Z"), "Asia/Bangkok")).toEqual(new Date("2026-12-14T00:00:00Z"));
    expect(historyStart(new Date("2026-12-13T22:00:00Z"), "Asia/Bangkok")).toEqual(new Date("2026-12-13T00:00:00Z"));
  });

  it("shows each person's day newest first, with Claude messages in a row on one line", async () => {
    const since = new Date("2026-12-14T00:00:00Z");
    const t = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00Z`);
    const zoe = await signUp(db, { name: "Zoe", email: "zoe@example.com", company: "Hooli", password: "a long password", timezone: "UTC" });
    await db.update(users).set({ createdAt: t("01:00") }).where(eq(users.id, zoe.user.id));
    await startSession(db, zoe.user.id, zoe.workspace.id, t("01:01"));
    await recordCheckIn(db, zoe.user.id, zoe.workspace.id, { tabId: TAB_B, path: "/app", title: "Queue | Ignita", visible: true }, t("01:02"));
    await recordCheckIn(db, zoe.user.id, zoe.workspace.id, { tabId: TAB_B, path: "/app/claude", title: "Ask Claude | Ignita", visible: true }, t("01:03"));
    await recordCheckIn(db, zoe.user.id, zoe.workspace.id, { tabId: TAB_B, path: "/app/claude", title: "Ask Claude | Ignita", visible: true }, t("01:04"));
    for (const at of ["01:03", "01:04"]) {
      await db.insert(claudeMessages).values({ id: `msg_${at}`, workspaceId: zoe.workspace.id, userId: zoe.user.id, role: "user", content: "hi", changes: [], createdAt: t(at) });
    }
    await db.insert(claudeMessages).values({ id: "msg_reply", workspaceId: zoe.workspace.id, userId: null, role: "assistant", content: "hello", changes: [], createdAt: t("01:04") });
    await db.insert(activity).values({ id: "act_zoe", workspaceId: zoe.workspace.id, userId: zoe.user.id, level: "info", message: "Zoe connected Slack.", createdAt: t("01:05") });
    await db.insert(activity).values({ id: "act_agent", workspaceId: zoe.workspace.id, userId: null, level: "info", message: "Agent ran.", createdAt: t("01:06") });
    await db.insert(activity).values({ id: "act_old", workspaceId: zoe.workspace.id, userId: zoe.user.id, level: "info", message: "Yesterday.", createdAt: new Date(since.getTime() - 60_000) });

    const history = await historySince(db, since);
    const zoeDay = history.find((h) => h.email === "zoe@example.com");
    expect(zoeDay?.workspace).toBe("Hooli");
    expect(zoeDay?.entries).toEqual([
      { kind: "action", at: t("01:05"), text: "Zoe connected Slack." },
      { kind: "claude", from: t("01:03"), to: t("01:04"), count: 2 },
      { kind: "online", from: t("01:02"), to: t("01:04"), pages: ["Queue", "Ask Claude"] },
      { kind: "signin", at: t("01:01") },
      { kind: "signup", at: t("01:00") },
    ]);
  });
});
