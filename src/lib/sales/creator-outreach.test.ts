import { beforeAll, describe, expect, it } from "vitest";
import type { askStructured } from "../agent/claude";
import { createLaunch } from "../agent/launches";
import { getDb, type Db } from "../db";
import type { Workspace } from "../db/schema";
import { createWorkspace, getWorkspaceById } from "../store";
import { createProspect, getProspect, markSent, rewriteProspect, salesStats, savePitch, setStage } from "./index";

let db: Db;
let workspace: Workspace;
let launchId = "";
const asked: Array<{ system: string; prompt: string }> = [];
const ask = (async (o: { system: string; prompt: string }) => {
  asked.push(o);
  return { firstName: "Mia", fit: "strong", fitReason: "Founders watch them.", hook: "weekly build videos", whyNow: "", subject: "", message: "Your weekly build videos are great. What do you charge for a post?", followUp1: "One.", followUp2: "Two." };
}) as unknown as typeof askStructured;
const read = async (link: string) => ({ url: link, title: "Mia", description: "", text: "" });

beforeAll(async () => {
  db = await getDb();
  const made = await createWorkspace(db, { name: "Creators test", timezone: "UTC" });
  workspace = (await getWorkspaceById(db, made.id))!;
  const launch = await createLaunch(
    db,
    workspace,
    { name: "CONNEX", type: "growth", product: "Ship overseas orders", audience: "Thai online sellers", goal: "100 signups", goalTarget: 100, voice: "", link: "", launchDate: "2027-01-15", channels: ["x"], contacts: [] },
    { now: new Date("2026-12-22T12:00:00Z") },
  );
  launchId = launch.id;
  await savePitch(db, workspace.id, launchId, "hey [first name], [about them]. want to buy CONNEX?");
});

describe("a creator in Sales", () => {
  it("is asked about a paid post, never sold to with the founder's customer pitch", async () => {
    const p = await createProspect(
      db,
      workspace,
      { launchId, name: "Mia", email: "", link: "https://www.youtube.com/@mia", channel: "other", notes: "Posts weekly build videos for founders.", kind: "creator", followers: 14_300 },
      { ask, read },
    );
    expect(p.kind).toBe("creator");
    expect(p.followers).toBe(14_300);
    expect(p.fromPitch).toBe(false);
    expect(p.message).not.toContain("want to buy");
    expect(asked.at(-1)!.system).toMatch(/pay them to try the product and post about it/i);
    expect(asked.at(-1)!.system).toMatch(/never name a price or budget/i);
    expect(asked.at(-1)!.system).not.toContain("The goal of the first message is a reply, not a sale.");

    await rewriteProspect(db, workspace, p, { ask, read });
    expect(asked.at(-1)!.system).toMatch(/pay them to try the product and post about it/i);
    expect((await getProspect(db, workspace.id, p.id)).kind).toBe("creator");

    await markSent(db, await getProspect(db, workspace.id, p.id));
    await setStage(db, await getProspect(db, workspace.id, p.id), "won");
    expect((await salesStats(db, workspace.id)).customers).toBe(0);
  });

  it("leaves everyone else as a possible customer", async () => {
    const p = await createProspect(db, workspace, { launchId, name: "Dana", email: "", link: "https://dana.example.com", channel: "other", notes: "Sells snacks." }, {
      ask: (async (o: { system: string }) => {
        asked.push({ system: o.system, prompt: "" });
        return { firstName: "Dana", fit: "some", fitReason: "", hook: "", whyNow: "", subject: "", aboutThem: "saw your snacks", followUp1: "", followUp2: "" };
      }) as unknown as typeof askStructured,
      read,
    });
    expect(p.kind).toBe("buyer");
    expect(p.followers).toBeNull();
    expect(p.fromPitch).toBe(true);
    expect(asked.at(-1)!.system).not.toMatch(/pay them to try/i);
  });
});
