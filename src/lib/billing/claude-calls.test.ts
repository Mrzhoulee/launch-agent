import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const replies: Array<Record<string, unknown> | Error> = [];
const next = async () => {
  const reply = replies.shift();
  if (reply instanceof Error) throw reply;
  return reply;
};

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { stream: () => ({ finalMessage: next }), create: next };
  },
}));

type Signed = { user: { id: string }; workspace: { id: string } };
const signedIn = vi.hoisted(() => ({ session: null as unknown, broken: false }));
vi.mock("../auth/session", () => ({
  getSession: async () => {
    if (signedIn.broken) throw new Error("cookies was called outside a request scope");
    return signedIn.session;
  },
}));

import { signUp } from "../accounts";
import { askStructured } from "../agent/claude";
import { askManager } from "../agent/manager";
import { describeImage } from "../agent/vision";
import { getDb, type Db } from "../db";
import { claudeCalls, type User, type Workspace } from "../db/schema";
import { recordClaudeCall } from "./claude-calls";
import { claudeActionsUsed } from "./usage";

const key = process.env.ANTHROPIC_API_KEY;
let db: Db;
let mia: { user: User; workspace: Workspace };
let leo: { user: User; workspace: Workspace };

beforeAll(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  db = await getDb();
  mia = await signUp(db, { name: "Mia", email: "mia.calls@example.com", company: "Acme", password: "a long password", timezone: "UTC" });
  leo = await signUp(db, { name: "Leo", email: "leo.calls@example.com", company: "Globex", password: "a long password", timezone: "UTC" });
});

afterAll(() => {
  process.env.ANTHROPIC_API_KEY = key;
});

beforeEach(async () => {
  replies.length = 0;
  signedIn.session = null;
  signedIn.broken = false;
  await db.delete(claudeCalls);
});

const signIn = (who: Signed) => {
  signedIn.session = who;
};
const saved = () => db.select().from(claudeCalls);
const ask = (more: Partial<Parameters<typeof askStructured>[0]> = {}) =>
  askStructured({ workspaceId: mia.workspace.id, feature: "find_people", system: "s", prompt: "p", schema: z.object({ ok: z.boolean() }), ...more });

describe("saving each Claude call", () => {
  it("saves one row for one action, adding up a search that paused", async () => {
    replies.push(
      { stop_reason: "pause_turn", content: [], parsed_output: null, usage: { input_tokens: 1_000, output_tokens: 100, server_tool_use: { web_search_requests: 2 } } },
      { stop_reason: "end_turn", content: [], parsed_output: { ok: true }, usage: { input_tokens: 3_000, output_tokens: 200, cache_read_input_tokens: 500, server_tool_use: { web_search_requests: 1 } } },
    );
    await ask();

    const rows = await saved();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      workspaceId: mia.workspace.id,
      userId: null,
      feature: "find_people",
      model: "claude-opus-5-5",
      inputTokens: 4_000,
      outputTokens: 300,
      cacheReadTokens: 500,
      cacheWriteTokens: 0,
      webSearches: 3,
      // 4,000 in at $4, 300 out at $20, 500 from the cache at $0.20, and 3 searches at a cent.
      costMicros: 16_000 + 6_000 + 100 + 30_000,
    });
    expect(rows[0]!.createdAt).toBeInstanceOf(Date);
  });

  it("remembers the signed in person, but only for their own company", async () => {
    const reply = { stop_reason: "end_turn", content: [], parsed_output: { ok: true }, usage: { input_tokens: 10, output_tokens: 10 } };
    signIn(mia);
    replies.push(reply);
    await ask();
    signIn(leo);
    replies.push(reply);
    await ask();
    expect((await saved()).map((r) => r.userId)).toEqual([mia.user.id, null]);
  });

  it("still saves the call when nobody can be looked up, like on a scheduled run", async () => {
    signedIn.broken = true;
    replies.push({ stop_reason: "end_turn", content: [], parsed_output: { ok: true }, usage: { input_tokens: 10, output_tokens: 10 } });
    expect(await ask()).toEqual({ ok: true });
    expect((await saved()).map((r) => r.userId)).toEqual([null]);
  });

  it("saves an answer that could not be used, because it used an action and credits", async () => {
    const before = await claudeActionsUsed(db, mia.workspace.id);
    replies.push({ stop_reason: "max_tokens", content: [], parsed_output: null, usage: { input_tokens: 10, output_tokens: 16_000 } });
    await expect(ask()).rejects.toThrow(/ran out of room/);
    expect(await saved()).toHaveLength(1);
    expect(await claudeActionsUsed(db, mia.workspace.id)).toBe(before + 1);
  });

  it("does not save a call that failed, because its action is given back", async () => {
    replies.push(Object.assign(new Error("overloaded"), { status: 529 }));
    await expect(ask()).rejects.toThrow(/busy/);
    expect(await saved()).toHaveLength(0);
  });

  it("keeps the tokens and leaves the cost empty when a model has no known price", async () => {
    await recordClaudeCall({ workspaceId: mia.workspace.id, feature: "plan", model: "claude-next", requests: [{ input_tokens: 5, output_tokens: 6 }] });
    expect((await saved())[0]).toMatchObject({ model: "claude-next", inputTokens: 5, outputTokens: 6, costMicros: null });
  });

  it("never breaks the feature when saving fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(recordClaudeCall({ workspaceId: "ws_gone", feature: "plan", model: "claude-opus-5-5", requests: [{}] })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
    expect(await saved()).toHaveLength(0);
  });
});

describe("the other places that use Claude", () => {
  it("saves every step of an Ask Claude chat for the person who asked", async () => {
    replies.push(
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "list_launches", input: {} }], usage: { input_tokens: 100, output_tokens: 20 } },
      { stop_reason: "end_turn", content: [{ type: "text", text: "You have no launches yet." }], usage: { input_tokens: 200, output_tokens: 30 } },
    );
    await askManager(db, mia.workspace, mia.user, "what is running?");
    const rows = await db.select().from(claudeCalls).where(eq(claudeCalls.feature, "chat"));
    expect(rows.map((r) => [r.userId, r.inputTokens, r.outputTokens])).toEqual([
      [mia.user.id, 100, 20],
      [mia.user.id, 200, 30],
    ]);
  });

  it("saves a look at an image", async () => {
    signIn(leo);
    replies.push({ stop_reason: "end_turn", content: [{ type: "text", text: "A red mug." }], usage: { input_tokens: 1_600, output_tokens: 12 } });
    expect(await describeImage(leo.workspace.id, "aGk=", "image/png")).toBe("A red mug.");
    expect((await saved()).map((r) => [r.workspaceId, r.userId, r.feature, r.model])).toEqual([[leo.workspace.id, leo.user.id, "images", "claude-haiku-5-5"]]);
  });
});
