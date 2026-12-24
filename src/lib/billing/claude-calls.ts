import { getDb } from "../db";
import { claudeCalls } from "../db/schema";
import { newId } from "../ids";
import type { ClaudeFeature } from "../types";
import { callCost, type CallUsage } from "./claude-cost";

/** The signed in person, when this is their company's work. Null on scheduled runs, where nobody is signed in. */
async function whoAsked(workspaceId: string): Promise<string | null> {
  try {
    // Loaded here because it needs a web request, and the agent also runs from a script.
    const { getSession } = await import("../auth/session");
    const session = await getSession();
    return session && session.workspace.id === workspaceId ? session.user.id : null;
  } catch {
    return null;
  }
}

/**
 * Saves one call to Claude for the admin page: who asked, what for, the tokens and the cost.
 * One call is one Claude action. A problem here never stops the work that needed Claude.
 */
export async function recordClaudeCall(call: {
  workspaceId: string;
  feature: ClaudeFeature;
  model: string;
  /** The usage of each request. A long web search takes more than one. */
  requests: Array<CallUsage | null | undefined>;
  /** Who asked, when the caller already knows. */
  userId?: string;
}): Promise<void> {
  try {
    const total = (pick: (u: CallUsage) => number | null | undefined) => call.requests.reduce((n, u) => n + ((u && pick(u)) || 0), 0);
    const db = await getDb();
    await db.insert(claudeCalls).values({
      id: newId("cc"),
      workspaceId: call.workspaceId,
      userId: call.userId ?? (await whoAsked(call.workspaceId)),
      feature: call.feature,
      model: call.model,
      inputTokens: total((u) => u.input_tokens),
      outputTokens: total((u) => u.output_tokens),
      cacheReadTokens: total((u) => u.cache_read_input_tokens),
      cacheWriteTokens: total((u) => u.cache_creation_input_tokens),
      webSearches: total((u) => u.server_tool_use?.web_search_requests),
      costMicros: callCost(call.model, call.requests),
      createdAt: new Date(),
    });
  } catch (err) {
    console.error("Could not save a Claude call", err);
  }
}
