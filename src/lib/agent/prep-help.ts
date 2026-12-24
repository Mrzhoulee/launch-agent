import { z } from "zod";
import type { Launch, Workspace } from "../db/schema";
import { formatDay } from "../time";
import type { ChecklistItem } from "../types";
import { askStructured } from "./claude";
import { productFacts } from "./product";

/**
 * "Help me do it" on a prep to-do. Claude writes short steps, and when the
 * to-do needs something written (a team brief, support answers, a pricing
 * table), it writes a first version too.
 */
export async function helpWithPrep(workspace: Workspace, launch: Launch, item: ChecklistItem): Promise<string> {
  const out = await askStructured({
    workspaceId: workspace.id,
    feature: "prep",
    system: [
      `You are Claude, helping ${workspace.name} get ready for a launch. Be practical and specific to this launch.`,
      "Plain words, short sentences. Do not use em dashes or en dashes. Never invent facts, prices or numbers; use placeholders in square brackets instead.",
    ].join("\n"),
    prompt: [
      `Launch: ${launch.name}, on ${formatDay(launch.launchDate)}.`,
      `What is launching: ${launch.product}`,
      `Audience: ${launch.audience}`,
      ...productFacts(launch),
      "",
      `To-do: ${item.label}`,
      item.area ? `Area: ${item.area}` : "",
      item.why ? `Why it matters: ${item.why}` : "",
      item.due ? `Due: ${formatDay(item.due)}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    schema: z.object({
      steps: z.array(z.string()).describe("Three to seven concrete steps to get this done, in order."),
      draft: z
        .string()
        .describe("If this to-do needs something written, like a team brief, support answers or a pricing table, a ready first version. Otherwise empty."),
    }),
    maxTokens: 6_000,
    effort: "low",
    purpose: "draft",
  });
  const steps = out.steps.slice(0, 8).map((s, i) => `${i + 1}. ${s.trim()}`);
  return [steps.join("\n"), out.draft.trim() ? `\nFirst draft:\n${out.draft.trim()}` : ""].join("\n").trim().slice(0, 6000);
}
