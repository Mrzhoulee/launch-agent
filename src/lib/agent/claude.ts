import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { recordClaudeCall } from "../billing/claude-calls";
import { callCost, type CallUsage } from "../billing/claude-cost";
import { chargeClaude, refundClaude } from "../billing/usage";
import { claudeDown, markClaudeDown } from "../claude-status";
import { claudeDraftModel, claudeModel, hasClaude } from "../config";
import type { ClaudeFeature } from "../types";

/** Claude is the engine for planning, drafting, rewriting and the launch manager. */

let client: Anthropic | undefined;

export function claude(): Anthropic {
  client ??= new Anthropic();
  return client;
}

/** Claude cannot be used until someone fixes it: no key, no credits, or a bad key. Callers fall back to templates. */
export class ClaudeUnavailableError extends Error {
  constructor(message = "Claude is not connected. Add ANTHROPIC_API_KEY to the server environment.") {
    super(message);
  }
}

/** Claude is busy or briefly unreachable. Worth trying again later. */
export class ClaudeBusyError extends Error {}

export const NO_CREDITS = "Claude has no API credits yet. Add credits in the Claude Console under Billing, and Claude switches back on by itself.";
const BAD_KEY = "The Anthropic API key on the server is not valid. Make a new key in the Claude Console and update ANTHROPIC_API_KEY.";

/** Turns an API failure into a plain message, and pauses Claude when the problem needs a person to fix. */
export function explainClaudeError(err: unknown): Error {
  const status = (err as { status?: number } | null)?.status;
  const text = err instanceof Error ? err.message : String(err);
  if (/credit balance is too low|purchase credits|billing/i.test(text) && (status === 400 || status === 402 || status === undefined)) {
    markClaudeDown(NO_CREDITS);
    return new ClaudeUnavailableError(NO_CREDITS);
  }
  if (status === 401 || status === 403 || /invalid x-api-key|authentication_error/i.test(text)) {
    markClaudeDown(BAD_KEY);
    return new ClaudeUnavailableError(BAD_KEY);
  }
  if (status === 429) return new ClaudeBusyError("Claude is getting too many requests right now. It tries again on the next run.");
  if (status === 500 || status === 502 || status === 503 || status === 529 || /overloaded|ECONNRESET|ETIMEDOUT|fetch failed/i.test(text)) {
    return new ClaudeBusyError("Claude is busy right now. It tries again on the next run.");
  }
  return err instanceof Error ? err : new Error(text);
}

/** Throws ClaudeUnavailableError when Claude cannot be used right now. */
export function assertClaude(): void {
  if (!hasClaude()) throw new ClaudeUnavailableError(claudeDown() ?? undefined);
}

/** One page a web search returned. */
export type WebResult = { url: string; title: string; pageAge: string | null };

/** Asks Claude for output that matches a zod schema and returns it parsed and validated. */
export async function askStructured<T extends z.ZodType>(opts: {
  /** The workspace this is for. Each call counts as one Claude action on its plan. Null for a visitor who is not signed in: nothing is charged or recorded. */
  workspaceId: string | null;
  /** False records the call but takes no Claude action from the plan. */
  charge?: boolean;
  /** Told the model and the cost once the call is done. */
  onCost?: (model: string, costMicros: number | null) => void;
  /** What this call is for, shown on the admin page. */
  feature: ClaudeFeature;
  system: string;
  prompt: string;
  schema: T;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  /** "plan" uses the main model, "draft" the faster drafting model. */
  purpose?: "plan" | "draft";
  /** Lets Claude search the web, up to maxUses searches, before it answers. domains limits it to those sites, or parts of them. */
  webSearch?: { maxUses: number; domains?: string[] };
  /** Told every page a web search returned, so what Claude says it found can be checked. */
  onSearch?: (result: WebResult) => void;
}): Promise<z.infer<T>> {
  assertClaude();
  const charged = opts.workspaceId !== null && opts.charge !== false;
  if (charged) await chargeClaude(opts.workspaceId!);
  const tools = opts.webSearch ? [{ type: "web_search_20250305" as const, name: "web_search" as const, max_uses: opts.webSearch.maxUses, ...(opts.webSearch.domains ? { allowed_domains: opts.webSearch.domains } : {}) }] : undefined;
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: opts.prompt }];
  const model = opts.purpose === "draft" ? claudeDraftModel() : claudeModel();
  const requests: CallUsage[] = [];
  let res;
  try {
    for (let turn = 0; ; turn++) {
      // Streamed: the SDK refuses a single long request once max_tokens is large, which a full launch plan needs.
      res = await claude()
        .messages.stream({
          model,
          max_tokens: opts.maxTokens ?? 16_000,
          system: opts.system,
          messages: [...messages],
          ...(tools ? { tools } : {}),
          output_config: {
            format: zodOutputFormat(opts.schema),
            ...(opts.effort ? { effort: opts.effort } : {}),
          },
        })
        .finalMessage();
      requests.push(res.usage);
      for (const block of opts.onSearch ? res.content : []) {
        // A search that failed carries an error here instead of a list.
        if (block.type !== "web_search_tool_result" || !Array.isArray(block.content)) continue;
        for (const r of block.content) opts.onSearch!({ url: r.url, title: r.title, pageAge: r.page_age });
      }
      // A long web search can pause the turn: send what Claude has so far back so it carries on.
      if (res.stop_reason !== "pause_turn" || turn >= 3) break;
      messages.push({ role: "assistant", content: res.content as Anthropic.ContentBlockParam[] });
    }
  } catch (err) {
    // A call that failed does not count against the plan.
    if (charged) await refundClaude(opts.workspaceId!).catch(() => undefined);
    throw explainClaudeError(err);
  }
  if (opts.workspaceId !== null) await recordClaudeCall({ workspaceId: opts.workspaceId, feature: opts.feature, model, requests });
  opts.onCost?.(model, callCost(model, requests));
  if (res.stop_reason === "max_tokens") {
    throw new Error("Claude ran out of room before finishing. Try again or shorten the launch details.");
  }
  if (res.parsed_output == null) throw new Error("Claude did not return a usable answer.");
  return res.parsed_output as z.infer<T>;
}

/** House rules every piece of writing follows. */
export const WRITING_RULES = [
  "Write like a sharp founder: plain words, specific, warm, no hype and no filler.",
  "Never invent customers, numbers, quotes, prices, links or features that are not in the launch details. If something is needed but unknown, write a short placeholder in square brackets such as [date].",
  "Where the reader should click, write [link] exactly. It becomes a tracked link.",
  "Sign emails as [Your name].",
  "Do not use em dashes or en dashes. Use at most two hashtags, and only on public social posts.",
].join("\n");
