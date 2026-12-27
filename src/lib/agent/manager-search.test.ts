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
