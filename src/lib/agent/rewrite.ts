import { z } from "zod";
import type { Launch, Task, Workspace } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import type { ActionPayload } from "../types";
import { askStructured } from "./claude";
import { sanitize, systemPrompt } from "./drafter";

/** Rewrites one draft with a plain instruction, like "shorter" or "more casual". Recipients never change. */
export async function rewriteDraft(
  workspace: Workspace,
  launch: Launch,
  task: Task,
  payload: ActionPayload,
  instruction: string,
): Promise<ActionPayload> {
  const limit = CATALOG[task.channel].limit;
  const prompt = [
    `Launch: ${launch.name}. ${launch.product}`,
    `Tool: ${CATALOG[task.channel].name}. ${limit ? `Keep the main text under ${limit} characters.` : ""}`,
    `Task brief: ${task.brief}`,
    "",
    "Current draft as JSON:",
    JSON.stringify(payload, null, 2),
    "",
    `Rewrite it following this instruction: ${instruction.trim().slice(0, 500)}`,
    "Keep any links exactly as they are.",
  ].join("\n");
  const system = systemPrompt(workspace);
  const ask = <T extends z.ZodType>(schema: T) => askStructured({ workspaceId: launch.workspaceId, feature: "rewrite", system, prompt, schema, maxTokens: 12_000, effort: "medium", purpose: "draft" });

  let next: ActionPayload;
  switch (payload.kind) {
    case "post":
    case "message":
      next = { ...payload, ...(await ask(z.object({ text: z.string() }))) };
      break;
    case "email":
      next = { ...payload, ...(await ask(z.object({ subject: z.string(), body: z.string() }))) };
      break;
    case "event":
      next = { ...payload, ...(await ask(z.object({ title: z.string(), description: z.string() }))) };
      break;
    case "clip":
      next = { ...payload, ...(await ask(z.object({ hook: z.string(), caption: z.string(), shots: z.array(z.string()) }))) };
      break;
    case "listing":
      next = { ...payload, ...(await ask(z.object({ title: z.string(), tagline: z.string(), body: z.string(), firstComment: z.string() }))) };
      break;
    case "article":
      next = { ...payload, ...(await ask(z.object({ title: z.string(), body: z.string(), tags: z.array(z.string()) }))) };
      break;
    case "newsletter":
      next = { ...payload, ...(await ask(z.object({ subject: z.string(), previewText: z.string(), body: z.string() }))) };
      break;
  }
  const [clean] = sanitize([next], launch, task);
  if (!clean) throw new Error("Claude returned a draft that could not be used.");
  // Recipients and invitees always stay as they were.
  if (clean.kind === "email" && payload.kind === "email") return { ...clean, to: payload.to, toName: payload.toName };
  if (clean.kind === "event" && payload.kind === "event") return { ...clean, attendees: payload.attendees, date: payload.date, time: payload.time };
  return clean;
}
