import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const calls: Array<Record<string, unknown>> = [];
const replies: Array<Record<string, unknown>> = [];

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      stream: (params: Record<string, unknown>) => {
        calls.push(params);
        return { finalMessage: async () => replies.shift() };
      },
    };
  },
}));

import { getDb } from "../db";
import { createWorkspace } from "../store";
import { askStructured } from "./claude";

const key = process.env.ANTHROPIC_API_KEY;
afterAll(() => {
  process.env.ANTHROPIC_API_KEY = key;
});

describe("asking Claude with web search", () => {
  it("sends the web search tool and carries on after a paused turn", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const db = await getDb();
    const ws = await createWorkspace(db, { name: "Search test", timezone: "UTC" });
    const paused = [{ type: "text", text: "Still searching" }];
    replies.push({ stop_reason: "pause_turn", content: paused, parsed_output: null }, { stop_reason: "end_turn", content: [], parsed_output: { ok: true } });

    const out = await askStructured({ workspaceId: ws.id, feature: "find_people", system: "s", prompt: "p", schema: z.object({ ok: z.boolean() }), webSearch: { maxUses: 4 } });

    expect(out).toEqual({ ok: true });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 4 }]);
    expect(calls[1]!.messages).toEqual([
      { role: "user", content: "p" },
      { role: "assistant", content: paused },
    ]);
  });

  it("limits the search to one site and passes on every page it returned", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    calls.length = 0;
    const db = await getDb();
    const ws = await createWorkspace(db, { name: "One site test", timezone: "UTC" });
    const found = (url: string) => ({ type: "web_search_tool_result", tool_use_id: "s", content: [{ type: "web_search_result", url, title: "Late again", page_age: "December 3, 2026", encrypted_content: "x" }] });
    replies.push(
      { stop_reason: "pause_turn", content: [found("https://www.quora.com/a")], parsed_output: null },
      { stop_reason: "end_turn", content: [found("https://www.quora.com/b"), { type: "web_search_tool_result", tool_use_id: "s", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } }], parsed_output: { ok: true } },
    );
    const seen: unknown[] = [];

    await askStructured({ workspaceId: ws.id, feature: "find_people", system: "s", prompt: "p", schema: z.object({ ok: z.boolean() }), webSearch: { maxUses: 3, domains: ["quora.com"] }, onSearch: (r) => void seen.push(r) });

    expect(calls[0]!.tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 3, allowed_domains: ["quora.com"] }]);
    expect(seen).toEqual(["a", "b"].map((p) => ({ url: `https://www.quora.com/${p}`, title: "Late again", pageAge: "December 3, 2026" })));
  });
});
