import { beforeAll, describe, expect, it } from "vitest";
import { signUp } from "./accounts";
import { adminOverview, adminPerson, byDay, feed, isOwner } from "./admin";
import { getDb, type Db } from "./db";
import { claudeCalls, launches, memberships, pageVisits, sessions, usage, users, workspaces, type User, type Workspace } from "./db/schema";
import { eq } from "drizzle-orm";
import { OWNER_EMAIL, type PersonHistory } from "./presence";
import type { ClaudeFeature } from "./types";

const NOW = new Date("2026-12-24T05:00:00Z"); // Noon in Bangkok.
const TZ = "Asia/Bangkok";

let db: Db;
let mia: { user: User; workspace: Workspace };
let leo: { user: User; workspace: Workspace };
let kim: User;

let n = 0;
async function call(who: { workspace: Workspace }, userId: string | null, feature: ClaudeFeature, costMicros: number | null, at: string) {
  await db.insert(claudeCalls).values({
    id: `cc_admin_${++n}`,
    workspaceId: who.workspace.id,
    userId,
    feature,
    model: "claude-opus-5-5",
    costMicros,
    createdAt: new Date(at),
  });
}

beforeAll(async () => {
  db = await getDb();
  mia = await signUp(db, { name: "Mia", email: "mia.admin@example.com", company: "Acme", password: "a long password", timezone: "UTC" });
  leo = await signUp(db, { name: "Leo", email: "leo.admin@example.com", company: "Globex", password: "a long password", timezone: "UTC" });
  // Kim joined Mia's company, and has no company of their own.
  const extra = await signUp(db, { name: "Kim", email: "kim.admin@example.com", company: "Left", password: "a long password", timezone: "UTC" });
  kim = extra.user;
  await db.delete(workspaces).where(eq(workspaces.id, extra.workspace.id));
  // Both join dates are set here, so the order does not depend on the time the tests run.
  await db.update(memberships).set({ createdAt: new Date("2026-11-20T00:00:00Z") }).where(eq(memberships.userId, mia.user.id));
  await db.insert(memberships).values({ id: "mem_kim", userId: kim.id, workspaceId: mia.workspace.id, role: "member", createdAt: new Date("2026-12-03T00:00:00Z") });
  await db.delete(sessions);

  await db.update(users).set({ createdAt: new Date("2026-11-20T00:00:00Z") }).where(eq(users.id, mia.user.id));
  await db.update(users).set({ createdAt: new Date("2026-12-02T00:00:00Z") }).where(eq(users.id, leo.user.id));
  await db.update(users).set({ createdAt: new Date("2026-12-03T00:00:00Z") }).where(eq(users.id, kim.id));
  await db.update(workspaces).set({ plan: "starter", planStatus: "active", bonusActions: 30 }).where(eq(workspaces.id, mia.workspace.id));
  await db.update(workspaces).set({ bonusActions: 100 }).where(eq(workspaces.id, leo.workspace.id));

  await db.insert(usage).values([
    { id: `${mia.workspace.id}:2026-11`, workspaceId: mia.workspace.id, month: "2026-11", claudeActions: 40, bonusUsed: 0, updatedAt: NOW },
    { id: `${mia.workspace.id}:2026-12`, workspaceId: mia.workspace.id, month: "2026-12", claudeActions: 120, bonusUsed: 0, updatedAt: NOW },
    // Leo used all 10 actions of the Free plan, then 5 bonus ones.
    { id: `${leo.workspace.id}:2026-11`, workspaceId: leo.workspace.id, month: "2026-11", claudeActions: 7, bonusUsed: 0, updatedAt: NOW },
    { id: `${leo.workspace.id}:2026-12`, workspaceId: leo.workspace.id, month: "2026-12", claudeActions: 10, bonusUsed: 5, updatedAt: NOW },
  ]);

  await call(mia, mia.user.id, "find_people", 200_000, "2026-12-20T03:00:00Z");
  await call(mia, mia.user.id, "find_people", 100_000, "2026-12-23T18:00:00Z"); // 1 AM on the 24th in Bangkok, so today.
  await call(mia, kim.id, "drafts", 1_000, "2026-12-23T10:00:00Z");
  await call(mia, null, "drafts", 2_000, "2026-12-24T04:00:00Z");
  await call(leo, leo.user.id, "chat", null, "2026-12-24T04:30:00Z");
  await call(leo, null, "inbox", 4_000, "2026-12-10T00:00:00Z");
  await call(mia, mia.user.id, "plan", 900_000, "2026-11-30T23:59:00Z"); // Last month.

  await db.insert(pageVisits).values({
    id: "pv_admin",
    userId: mia.user.id,
    workspaceId: mia.workspace.id,
    tab: `${mia.user.id}:tab`,
    path: "/app",
    title: "Queue | Ignita",
    startedAt: new Date("2026-12-24T03:00:00Z"),
    lastSeenAt: new Date("2026-12-24T03:10:00Z"),
  });
  const launch = (id: string, status: "active" | "done") => ({
    id,
    workspaceId: mia.workspace.id,
    name: `Launch ${id}`,
    type: "product" as const,
    product: "p",
    audience: "a",
    goal: "g",
    launchDate: "2026-12-30",
    channels: [],
    contacts: [],
    checklist: [],
    status,
    createdAt: NOW,
  });
  await db.insert(launches).values([launch("lch_a1", "active"), launch("lch_a2", "active"), launch("lch_a3", "done")]);
});

describe("who can open the admin page", () => {
  it("is only the founder and Ignita's own mailbox, even with ADMIN_EMAILS set", () => {
    process.env.ADMIN_EMAILS = "helper@example.com";
    expect(isOwner(OWNER_EMAIL)).toBe(true);
    expect(isOwner(OWNER_EMAIL.toUpperCase())).toBe(true);
    expect(isOwner("admin@ignita.dev")).toBe(true);
    expect(isOwner("helper@example.com")).toBe(false);
    expect(isOwner("admin@ignita.dev.example.com")).toBe(false);
    expect(isOwner("")).toBe(false);
    delete process.env.ADMIN_EMAILS;
  });
});

describe("the admin page numbers", () => {
  it("adds up people, actions and credits for this month and today", async () => {
    const o = await adminOverview(db, NOW, TZ);
    expect(o.people).toBe(3);
    expect(o.newPeople).toBe(2);
    expect(o.actions).toBe(135);
    expect(o.month).toEqual({ actions: 6, costMicros: 307_000, unpriced: 1 });
    expect(o.today).toEqual({ actions: 3, costMicros: 102_000, unpriced: 1 });
    expect(o.costsFrom).toEqual(new Date("2026-11-30T23:59:00Z"));
  });

  it("shows what the credits went on, most expensive first", async () => {
    const o = await adminOverview(db, NOW, TZ);
    expect(o.features).toEqual([
      { feature: "find_people", label: "Finding people", actions: 2, costMicros: 300_000, unpriced: 0 },
      { feature: "inbox", label: "Answering customers", actions: 1, costMicros: 4_000, unpriced: 0 },
      { feature: "drafts", label: "Writing drafts", actions: 2, costMicros: 3_000, unpriced: 0 },
      { feature: "chat", label: "Ask Claude chat", actions: 1, costMicros: 0, unpriced: 1 },
    ]);
  });

  it("lists each company with its people, actions used and left, and credits", async () => {
    const { companies } = await adminOverview(db, NOW, TZ);
    expect(companies.map((c) => c.name)).toEqual(["Acme", "Globex"]);
    const [acme, globex] = companies;
    expect(acme).toMatchObject({
      plan: "Starter",
      used: 120,
      left: 600 - 120 + 30,
      launches: 2,
      spend: { actions: 4, costMicros: 303_000, unpriced: 0 },
      alone: { actions: 1, costMicros: 2_000, unpriced: 0 },
      lastSeenAt: new Date("2026-12-24T03:10:00Z"),
    });
    expect(acme!.people.map((p) => [p.name, p.role, p.spend.actions, p.spend.costMicros])).toEqual([
      ["Mia", "owner", 2, 300_000],
      ["Kim", "member", 1, 1_000],
    ]);
    // Never seen since signing up, so that is the last time.
    expect(acme!.people[1]!.lastSeenAt).toEqual(new Date("2026-12-03T00:00:00Z"));
    expect(globex).toMatchObject({ plan: "Free", used: 15, left: 100, launches: 0 });
  });
});

describe("one person", () => {
  it("shows their companies, what they used Claude for and their totals", async () => {
    const p = await adminPerson(db, mia.user.id, NOW);
    expect(p).toMatchObject({
      name: "Mia",
      email: "mia.admin@example.com",
      signedUpAt: new Date("2026-11-20T00:00:00Z"),
      lastSeenAt: new Date("2026-12-24T03:10:00Z"),
      used: { month: 2, ever: 3 },
      month: { actions: 2, costMicros: 300_000 },
      ever: { actions: 3, costMicros: 1_200_000 },
      costsFrom: new Date("2026-11-30T23:59:00Z"),
    });
    expect(p!.companies.map((c) => [c.name, c.used])).toEqual([["Acme", 120]]);
    expect(p!.features.map((f) => [f.label, f.actions])).toEqual([["Finding people", 2]]);
    expect(p!.launches.map((l) => [l.name, l.status])).toEqual([
      ["Launch lch_a1", "active"],
      ["Launch lch_a2", "active"],
      ["Launch lch_a3", "done"],
    ]);
  });

  it("counts everything as theirs when they are the only one in the company, back to before costs were saved", async () => {
    const p = await adminPerson(db, leo.user.id, NOW);
    expect(p).toMatchObject({
      used: { month: 15, ever: 22 },
      month: { actions: 2, costMicros: 4_000, unpriced: 1 },
      ever: { actions: 2, costMicros: 4_000, unpriced: 1 },
    });
    expect(p!.features.map((f) => f.label)).toEqual(["Answering customers", "Ask Claude chat"]);
  });

  it("is null for someone who does not exist", async () => {
    expect(await adminPerson(db, "usr_nobody", NOW)).toBeNull();
  });
});

describe("the activity list", () => {
  const at = (iso: string) => new Date(iso);
  const people: PersonHistory[] = [
    {
      userId: "u1",
      name: "Mia",
      email: "mia@example.com",
      workspace: "Acme",
      entries: [
        { kind: "action", at: at("2026-12-24T03:00:00Z"), text: "Mia connected Slack." },
        { kind: "signin", at: at("2026-12-23T16:59:00Z") },
      ],
    },
    { userId: "u2", name: "Leo", email: "leo@example.com", workspace: "Globex", entries: [{ kind: "signin", at: at("2026-12-23T17:00:00Z") }] },
  ];

  it("mixes everyone by time, newest first, up to a limit", () => {
    expect(feed(people, 10).map((f) => [f.name, f.workspace, f.entry.kind])).toEqual([
      ["Mia", "Acme", "action"],
      ["Leo", "Globex", "signin"],
      ["Mia", "Acme", "signin"],
    ]);
    expect(feed(people, 2)).toHaveLength(2);
  });

  it("splits into days in the reader's own timezone", () => {
    const days = byDay(feed(people, 10), "Asia/Bangkok");
    expect(days.map((d) => [d.date, d.items.length])).toEqual([
      ["2026-12-24", 2],
      ["2026-12-23", 1],
    ]);
  });
});
