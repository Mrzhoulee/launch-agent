import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { workspaces, type Workspace } from "../db/schema";
import { createWorkspace, listConnections, upsertConnection } from "../store";
import type { IntegrationId } from "../types";
import { FOCUS_TOOLS, planTools, type Readiness } from "./focus";
import { focusStatus, toolsForPlan } from "./readiness";

/** Plans go to the connected focus tools first, and what is left out is named instead of silently planned. */

const ready = (states: Partial<Record<IntegrationId, Readiness>>) => (id: IntegrationId) => states[id] ?? "off";

describe("which tools a plan uses", () => {
  it("has the twelve tools Ignita leans on", () => {
    expect([...FOCUS_TOOLS].sort()).toEqual(["buffer", "canva", "facebook", "gmail", "instagram", "linkedin", "mailchimp", "postiz", "product_hunt", "reddit", "tiktok", "x"]);
  });

  it("plans only what is connected or has nothing to connect, and names the rest", () => {
    const use = planTools(["x", "linkedin", "gmail", "reddit", "mailchimp", "product_hunt"], ready({ linkedin: "connected", gmail: "connected", x: "one_tap", reddit: "by_hand", product_hunt: "by_hand" }));
    expect(use.focus).toEqual(["linkedin", "gmail", "reddit", "product_hunt"]);
    expect(use.left).toEqual(["x", "mailchimp"]);
  });

  it("keeps a customer's own picks outside the twelve, as extras", () => {
    const use = planTools(["gmail", "slack", "devto"], ready({ gmail: "connected", slack: "connected" }));
    expect(use.focus).toEqual(["gmail"]);
    expect(use.extra).toEqual(["slack"]);
    expect(use.left).toEqual(["devto"]);
  });

  it("gives a new workspace two feeds it can post to by hand, X and LinkedIn first", () => {
    const use = planTools(["threads", "facebook", "linkedin", "x", "reddit"], ready({ threads: "one_tap", facebook: "one_tap", linkedin: "one_tap", x: "one_tap", reddit: "by_hand" }));
    expect(use.focus).toEqual(["linkedin", "x", "reddit"]);
    expect(use.left).toEqual(["threads", "facebook"]);
  });

  it("never ends with an empty plan", () => {
    expect(planTools(["gmail"], ready({})).focus).toEqual(["gmail"]);
  });

  it("does not plan tools that are not places to post, like Canva and Buffer", () => {
    const use = planTools(["canva", "buffer", "x"], ready({ canva: "connected", buffer: "connected", x: "connected" }), { canva: true });
    expect(use.focus).toEqual(["x"]);
    expect(use.canva).toBe(true);
  });
});

describe("how ready a workspace is", () => {
  let db: Db;
  let ws: Workspace;

  beforeAll(async () => {
    db = await getDb();
    ws = await createWorkspace(db, { name: "Focus", timezone: "Asia/Bangkok" });
    [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
  });
  afterEach(() => vi.unstubAllEnvs());

  it("says which focus tools are on and puts one connection for every feed first", async () => {
    const s = focusStatus(ws, await listConnections(db, ws.id));
    expect(s.on).toEqual(["reddit", "product_hunt"]);
    expect(s.missing[0]).toEqual({ id: "buffer", locked: false });
    expect(s.missing.filter((m) => m.id === "buffer" || m.id === "postiz")).toHaveLength(1);
    // Nobody can connect Canva while the server has no keys for it, so it is not offered.
    expect(s.missing.map((m) => m.id)).not.toContain("canva");
  });

  it("offers Canva once the server has its keys", async () => {
    vi.stubEnv("CANVA_CLIENT_ID", "id");
    vi.stubEnv("CANVA_CLIENT_SECRET", "secret");
    expect(focusStatus(ws, await listConnections(db, ws.id)).missing.map((m) => m.id)).toContain("canva");
  });

  it("counts Facebook, Instagram, TikTok, LinkedIn and X as connected through Buffer", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "buffer", secrets: { apiKey: "k" }, connected: true });
    const linked = await listConnections(db, ws.id);
    expect(focusStatus(ws, linked).on).toEqual(["facebook", "instagram", "tiktok", "reddit", "x", "linkedin", "buffer", "product_hunt"]);
    const use = toolsForPlan(ws, linked, ["facebook", "tiktok", "gmail", "reddit"]);
    expect(use.focus).toEqual(["facebook", "tiktok", "reddit"]);
    expect(use.left).toEqual(["gmail"]);
  });

  it("marks what the Free plan cannot connect", async () => {
    const free = await createWorkspace(db, { name: "Free", timezone: "Asia/Bangkok" });
    const s = focusStatus({ ...free, plan: "free" }, await listConnections(db, free.id));
    expect(s.missing.find((m) => m.id === "buffer")?.locked).toBe(true);
    expect(s.missing.findIndex((m) => m.locked)).toBeGreaterThanOrEqual(s.missing.filter((m) => !m.locked).length);
  });
});
