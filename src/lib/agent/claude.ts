import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { chargeClaude } from "../billing/usage";
import { claudeDraftModel, claudeModel } from "../config";

/** Claude is the engine for planning, drafting, rewriting and the launch manager. */

let client: Anthropic | undefined;

export function claude(): Anthropic {
  client ??= new Anthropic();
  return client;
}

export class ClaudeUnavailableError extends Error {
  constructor() {
    super("Claude is not connected. Add ANTHROPIC_API_KEY to the server environment.");
  }
}

/** Asks Claude for output that matches a zod schema and returns it parsed and validated. */
export async function askStructured<T extends z.ZodType>(opts: {
  /** The workspace this is for. Each call counts as one Claude action on its plan. */
  workspaceId: string;
  system: string;
  prompt: string;
  schema: T;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  /** "plan" uses the main model, "draft" the faster drafting model. */
  purpose?: "plan" | "draft";
}): Promise<z.infer<T>> {
  if (!process.env.ANTHROPIC_API_KEY) throw new ClaudeUnavailableError();
  await chargeClaude(opts.workspaceId);
  const res = await claude().messages.parse({
    model: opts.purpose === "draft" ? claudeDraftModel() : claudeModel(),
    max_tokens: opts.maxTokens ?? 16_000,
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
    output_config: {
      format: zodOutputFormat(opts.schema),
      ...(opts.effort ? { effort: opts.effort } : {}),
    },
  });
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
