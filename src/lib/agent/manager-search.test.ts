import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Params = { tools: Array<Record<string, unknown>>; system: string; messages: Array<{ role: string; content: unknown }> };
const calls: Params[] = [];
const replies: Array<Record<string, unknown>> = [];

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      stream: (params: Params) => {
        calls.push({ ...params, messages: [...params.messages] });
        return { finalMessage: async () => replies.shift() };
      },
    };
  },
}));

import { signUp } from "../accounts";
import { claudeActionsUsed } from "../billing/usage";
import { getDb, type Db } from "../db";
import { claudeCalls, claudeMessages, type User, type Workspace } from "../db/schema";
import { createLaunch } from "./launches";
import { askManager } from "./manager";

const key = process.env.ANTHROPIC_API_KEY;
const usage = { input_tokens: 10, output_tokens: 10, server_tool_use: { web_search_requests: 1 } };
const search = (id: string) => [
  { type: "server_tool_use", id, name: "web_search", input: { query: "build in public creators" } },
  { type: "web_search_tool_result", tool_use_id: id, content: [] },
];
const text = (t: string) => ({ type: "text", text: t });

let db: Db;
let user: User;
let workspace: Workspace;

beforeAll(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  db = await getDb();
  ({ user, workspace } = await signUp(db, { name: "Mia", email: "mia.search@example.com", company: "Acme", password: "a long password", timezone: "UTC" }));
});

afterAll(() => {
  process.env.ANTHROPIC_API_KEY = key;
});

beforeEach(async () => {
  calls.length = 0;
  replies.length = 0;
  await db.delete(claudeMessages);
  await db.delete(claudeCalls);
});

describe("searching the web from Ask Claude", () => {
  it("gives Claude web search next to the launch tools and tells it to use it", async () => {
    replies.push({ stop_reason: "end_turn", content: [text("Hi")], usage });
    await askManager(db, workspace, user, "find 20 creators");
    expect(calls[0]!.tools).toContainEqual({ type: "web_search_20250305", name: "web_search", max_uses: 8 });
    expect(calls[0]!.tools.map((t) => t.name)).toContain("list_launches");
    expect(calls[0]!.system).toMatch(/search the web/i);
  });

  it("keeps a sentence whole when its sources split it into pieces", async () => {
    replies.push({ stop_reason: "end_turn", content: [...search("s1"), text("Mia posts "), text("daily builds"), text(" on X.")], usage });
    const reply = await askManager(db, workspace, user, "find creators");
    expect(reply.text).toBe("Mia posts daily builds on X.");
  });

  it("carries on after a paused search, keeps what was written, and counts it as one action", async () => {
    const before = await claudeActionsUsed(db, workspace.id);
    const paused = [text("First half."), ...search("s1")];
    replies.push({ stop_reason: "pause_turn", content: paused, usage }, { stop_reason: "end_turn", content: [...search("s2"), text("Second half.")], usage });
    const reply = await askManager(db, workspace, user, "find creators");
    expect(reply.text).toBe("First half.\n\nSecond half.");
    expect(calls[1]!.messages.at(-1)).toEqual({ role: "assistant", content: paused });
    // The tools must not change halfway, or Claude's earlier thinking is refused.
    expect(calls[1]!.tools).toEqual(calls[0]!.tools);
    expect((await claudeActionsUsed(db, workspace.id)) - before).toBe(1);
  });
});

describe("Sales from Ask Claude", () => {
  it("puts the people and messages it wrote in Sales, sends nothing, and says what it did", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const launch = await createLaunch(
      db,
      workspace,
      { name: "CONNEX", type: "growth", product: "Ship overseas orders", audience: "Thai online sellers", goal: "100 signups", goalTarget: 100, voice: "", link: "", launchDate: "2027-01-15", channels: ["x"], contacts: [] },
      { now: new Date("2026-12-22T12:00:00Z") },
    );
    process.env.ANTHROPIC_API_KEY = "test-key";
    const people = ["leo", "nadia"].map((n) => ({ name: n, link: `https://x.com/${n}`, kind: "creator", about: "Posts builds.", fit: "strong", message: "Your builds are honest. Open to a paid post?", follow_up_1: "One.", follow_up_2: "Two." }));
    replies.push(
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "add_to_sales", input: { launch_id: launch.id, people, find_emails: true } }], usage },
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t2", name: "list_sales", input: {} }], usage },
      { stop_reason: "end_turn", content: [text("Both are in Sales.")], usage },
    );
    const reply = await askManager(db, workspace, user, "draft messages for them on Sales");
    expect(reply.changes).toEqual(["Added 2 people to Sales with a first message each", "Looking for 2 emails. Each one found waits in your Queue"]);
    const listed = JSON.parse((calls[2]!.messages.at(-1)!.content as Array<{ content: string }>)[0]!.content);
    expect(listed.map((p: { name: string; stage: string; audience: string }) => [p.name, p.stage, p.audience])).toEqual([
      ["leo", "to send", "Audience size not confirmed"],
      ["nadia", "to send", "Audience size not confirmed"],
    ]);
  });

  it("never says Done when a reply was cut off", async () => {
    replies.push({ stop_reason: "max_tokens", content: [{ type: "tool_use", id: "t1", name: "add_to_sales", input: {} }], usage });
    const reply = await askManager(db, workspace, user, "draft 200 messages");
    expect(reply.text).toBe("That was too much to finish in one go, so nothing was changed in the last step. Ask me for fewer at a time.");
  });
});

describe("asking Claude what is working", () => {
  it("answers from the workspace's own numbers, with no rate when nobody was written to", async () => {
    replies.push({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "get_success_rate", input: {} }], usage }, { stop_reason: "end_turn", content: [text("Nobody has been written to yet.")], usage });
    const reply = await askManager(db, workspace, user, "what is my reply rate?");
    expect(reply.text).toBe("Nobody has been written to yet.");
    const [result] = calls[1]!.messages.at(-1)!.content as Array<{ type: string; content: string; is_error?: boolean }>;
    expect(result!.is_error).toBeFalsy();
    expect(result!.content).toContain('"written_to":0');
    expect(result!.content).toContain('"reply_rate_percent":null');
  });
});
