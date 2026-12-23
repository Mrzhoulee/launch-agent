import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { signUp } from "./accounts";
import { createLaunch, duplicateLaunch } from "./agent/launches";
import { getDb, type Db } from "./db";
import { launches, tasks, type Launch, type Workspace } from "./db/schema";
import { newId } from "./ids";
import { loadSharedPlan, setPlanPublic } from "./share";

let db: Db;
let workspace: Workspace;
let launch: Launch;

const fresh = async () => (await db.select().from(launches).where(eq(launches.id, launch.id)))[0]!;

beforeAll(async () => {
  db = await getDb();
  ({ workspace } = await signUp(db, { name: "Otto", email: "share@example.com", company: "Secret Co", password: "a long enough password", timezone: "Asia/Bangkok" }));
  launch = await createLaunch(
    db,
    workspace,
    {
      name: "Glow",
      type: "growth",
      product: "NOTE TO CLAUDE never mention the raise",
      audience: "AUDIENCE NOTE",
      goal: "50 testers",
      goalTarget: 50,
      voice: "VOICE NOTE",
      link: "https://glow.example",
      launchDate: "2027-01-04",
      channels: ["x", "gmail"],
      contacts: [{ name: "Mia Chen", email: "mia@northwind.com" }],
    },
    { plan: false },
  );
  const row = (over: Partial<typeof tasks.$inferInsert>) => ({
    id: newId("tsk"), launchId: launch.id, offsetDays: 0, dueDate: "2027-01-04", dueTime: "10:00", channel: "x" as const, kind: "post" as const,
    title: "Share results", brief: "Say what we learned", status: "planned" as const, createdAt: new Date(), ...over,
  });
  await db.insert(tasks).values([
    row({}),
    row({ channel: "gmail", kind: "email", title: "Email Mia Chen", brief: "Write to mia@northwind.com", dueTime: "11:00" }),
    row({ title: "Dropped idea", status: "skipped" }),
  ]);
});

describe("public plans", () => {
  it("starts private", async () => {
    expect((await fresh()).shareToken).toBeNull();
    expect(await loadSharedPlan(db, "")).toBeNull();
    expect(await loadSharedPlan(db, "null")).toBeNull();
    expect(await loadSharedPlan(db, launch.id)).toBeNull();
    expect(await loadSharedPlan(db, launch.feedToken!)).toBeNull();
  });

  it("shows the plan and keeps everything else private", async () => {
    const token = (await setPlanPublic(db, await fresh(), true))!;
    const plan = (await loadSharedPlan(db, token))!;
    expect(plan.goal).toBe("50 testers");
    expect(plan.tasks.map((t) => t.title)).toEqual(["Share results", "Personal outreach email"]);
    expect(JSON.stringify(plan)).not.toMatch(/Mia|northwind|NOTE|Secret Co|Dropped idea|share@example/);
  });

  it("keeps the link when turned on twice, and kills it when turned off", async () => {
    const first = (await fresh()).shareToken!;
    expect(await setPlanPublic(db, await fresh(), true)).toBe(first);
    expect(await setPlanPublic(db, await fresh(), false)).toBeNull();
    expect(await loadSharedPlan(db, first)).toBeNull();
    expect(await setPlanPublic(db, await fresh(), true)).not.toBe(first);
  });

  it("makes copies private", async () => {
    const copy = await duplicateLaunch(db, workspace, await fresh(), { name: "Copy", launchDate: "2027-02-01" });
    expect(copy.shareToken).toBeNull();
  });
});
