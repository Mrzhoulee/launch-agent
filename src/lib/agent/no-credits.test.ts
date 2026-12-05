import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The Anthropic API answers like it does for an account with no credits.
vi.mock("@anthropic-ai/sdk", () => {
  class NoCredits extends Error {
    status = 400;
  }
  const fail = async () => {
    throw new NoCredits("400 Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.");
  };
  return {
    default: class {
      messages = { parse: fail, create: fail };
    },
  };
});

import { claudeActionsUsed } from "../billing/usage";
import { getDb, type Db } from "../db";
import { activity, launches, tasks } from "../db/schema";
import { hasClaude } from "../config";
import { createWorkspace } from "../store";
import { createLaunch } from "./launches";
import { runAgent } from "./runner";

let db: Db;
const before = process.env.ANTHROPIC_API_KEY;

describe("Claude with no API credits", () => {
  beforeAll(async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    db = await getDb();
  });
  afterAll(() => {
    process.env.ANTHROPIC_API_KEY = before;
  });

  it("still saves and plans the launch with the starter playbook, then drafts with templates", async () => {
    const ws = await createWorkspace(db, { name: "No credits Inc", timezone: "Asia/Bangkok" });
    expect(hasClaude()).toBe(true);

    const launch = await createLaunch(db, ws, {
      name: "Credits test",
      type: "product",
      product: "A tool that runs launches",
      audience: "Founders",
      goal: "100 signups",
      goalTarget: 100,
      voice: "",
      link: "",
      launchDate: "2027-01-20",
      channels: ["x", "slack"],
      contacts: [],
    });

    const [saved] = await db.select().from(launches).where(eq(launches.id, launch.id));
    expect(saved?.plannedBy).toBe("template");
    const plan = await db.select().from(tasks).where(eq(tasks.launchId, launch.id));
    expect(plan.length).toBeGreaterThan(0);

    const log = await db.select().from(activity).where(eq(activity.launchId, launch.id));
    expect(log.some((l) => /no API credits/i.test(l.message))).toBe(true);

    // The failed call did not count against the plan, and Claude is paused so templates take over.
    expect(await claudeActionsUsed(db, ws.id)).toBe(0);
    expect(hasClaude()).toBe(false);

    const run = await runAgent(db, ws, { trigger: "manual", now: new Date("2027-01-18T05:00:00Z"), horizonHours: 24 * 400 });
    expect(run.stats?.drafted ?? 0).toBeGreaterThan(0);
    expect(run.stats?.failed ?? 0).toBe(0);
  });
});
