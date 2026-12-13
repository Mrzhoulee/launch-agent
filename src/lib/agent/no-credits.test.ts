import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";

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
      messages = { parse: fail, create: fail, stream: () => ({ finalMessage: fail }) };
    },
  };
});

import { claudeActionsUsed } from "../billing/usage";
import { getDb } from "../db";
import { launches, tasks } from "../db/schema";
import { hasClaude } from "../config";
import { createWorkspace } from "../store";
import { createLaunch, type NewLaunch } from "./launches";
import { runAgent } from "./runner";

const env = { key: process.env.ANTHROPIC_API_KEY, demo: process.env.DEMO_MODE };
afterAll(() => {
  process.env.ANTHROPIC_API_KEY = env.key;
  process.env.DEMO_MODE = env.demo;
});

const input: NewLaunch = {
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
};

describe("on the live site, Claude does the work or nothing happens", () => {
  it("refuses to create a launch without credits, saves nothing, and charges nothing", async () => {
    const db = await getDb();
    const ws = await createWorkspace(db, { name: "No credits Inc", timezone: "Asia/Bangkok" });

    // A launch made earlier while testing locally, so the agent has steps to write.
    process.env.ANTHROPIC_API_KEY = "";
    const earlier = await createLaunch(db, ws, { ...input, name: "Earlier launch" });

    // Now behave like the live site: a key with no credits, and no templates.
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    process.env.DEMO_MODE = "false";
    expect(hasClaude()).toBe(true);

    await expect(createLaunch(db, ws, input)).rejects.toThrow(/no API credits/i);
    const saved = await db.select().from(launches).where(eq(launches.workspaceId, ws.id));
    expect(saved.map((l) => l.id)).toEqual([earlier.id]);
    expect(await claudeActionsUsed(db, ws.id)).toBe(0);
    expect(hasClaude()).toBe(false);

    // The agent writes nothing, says why, and leaves every step waiting for Claude.
    const run = await runAgent(db, ws, { trigger: "manual", now: new Date("2027-01-18T05:00:00Z"), horizonHours: 24 * 400 });
    expect(run.stats?.drafted ?? 0).toBe(0);
    expect(run.summary).toMatch(/Nothing was written/);
    const waiting = await db.select().from(tasks).where(eq(tasks.launchId, earlier.id));
    expect(waiting.every((t) => t.status === "planned")).toBe(true);
  });
});
