import { beforeAll, describe, expect, it } from "vitest";
import { createLaunch } from "../agent/launches";
import { getDb, type Db } from "../db";
import type { Workspace } from "../db/schema";
import { PageError } from "../page-reader";
import { createWorkspace, getWorkspaceById } from "../store";
import { addPeople } from "./from-chat";
import { listProspects } from "./index";

let db: Db;
let workspace: Workspace;
let launchId = "";
const fetchHtml = async (asked: string) => {
  const link = asked.replace("?app=desktop", "");
  if (link.endsWith("@gone")) throw new PageError("The page answered with error 404. Check that it is public.");
  return { html: '{"accessibilityLabel":"5 subscribers, 10 videos"}' };
};
const person = (name: string, link: string, more: Record<string, unknown> = {}) => ({
  name,
  link,
  kind: "creator",
  about: `${name} posts build videos.`,
  detail: "build videos",
  fit: "strong",
  fit_reason: "Founders watch them.",
  message: `Your build videos are honest — we made CONNEX. Open to a paid post, and what do you charge?`,
  follow_up_1: "One.",
  follow_up_2: "Two.",
  ...more,
});

beforeAll(async () => {
  db = await getDb();
  const made = await createWorkspace(db, { name: "From chat test", timezone: "UTC" });
  workspace = (await getWorkspaceById(db, made.id))!;
  const launch = await createLaunch(
    db,
    workspace,
    { name: "CONNEX", type: "growth", product: "Ship overseas orders", audience: "Thai online sellers", goal: "100 signups", goalTarget: 100, voice: "", link: "", launchDate: "2027-01-15", channels: ["x"], contacts: [] },
    { now: new Date("2026-12-22T12:00:00Z") },
  );
  launchId = launch.id;
});

describe("people Ask Claude puts in Sales", () => {
  it("saves each one with the message as written, and reports the real audience size", async () => {
    const results = await addPeople(
      db,
      workspace,
      launchId,
      [
        person("Mia", "https://www.youtube.com/@mia/shorts", { followers: "50K" }),
        person("Leo", "https://x.com/leo"),
        person("Gone", "https://www.youtube.com/@gone"),
        person("Mia again", "https://www.youtube.com/@mia"),
        person("Dana", "https://dana.example.com", { kind: "buyer", email: "Dana@dana.example.com", subject: "shipping to japan" }),
        person("No message", "https://x.com/empty", { message: " " }),
        person("Bad link", "javascript:alert(1)"),
      ],
      { fetchHtml },
    );
    expect(results).toEqual([
      { name: "Mia", added: true, audience: "5 subscribers" },
      { name: "Leo", added: true, audience: "Audience size not confirmed" },
      { name: "Gone", added: false, problem: "Their channel no longer exists." },
      { name: "Mia again", added: false, problem: "Already in Sales." },
      { name: "Dana", added: true },
      { name: "No message", added: false, problem: "The message is empty." },
      { name: "Bad link", added: false, problem: "That link does not look right. Paste the full address of their site or profile." },
    ]);

    const rows = await listProspects(db, workspace.id, ["draft"]);
    expect(rows.map((r) => r.name)).toEqual(["Mia", "Leo", "Dana"]);
    const [mia, , dana] = rows;
    expect(mia).toMatchObject({ link: "https://www.youtube.com/@mia", kind: "creator", followers: 5, channel: "other", stage: "draft", sentAt: null, followUps: ["One.", "Two."] });
    expect(mia!.message).toBe("Your build videos are honest, we made CONNEX. Open to a paid post, and what do you charge?");
    expect(mia!.research).toMatchObject({ fit: "strong", hook: "build videos", source: "Ask Claude" });
    expect(dana).toMatchObject({ kind: "buyer", channel: "email", email: "dana@dana.example.com", subject: "shipping to japan", followers: null });
  });
});
