import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { claudeModel } from "../config";

let client: Anthropic | undefined;

function getClient(): Anthropic {
  client ??= new Anthropic();
  return client;
}

/** Asks Claude for output that matches a zod schema and returns it parsed and validated. */
export async function askStructured<T extends z.ZodType>(opts: {
  system: string;
  prompt: string;
  schema: T;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
}): Promise<z.infer<T>> {
  const res = await getClient().messages.parse({
    model: claudeModel(),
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
  if (res.parsed_output == null) {
    throw new Error("Claude did not return a usable answer.");
  }
  return res.parsed_output as z.infer<T>;
}
