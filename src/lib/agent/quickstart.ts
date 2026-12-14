import { z } from "zod";
import { CATALOG, isChannel } from "../integrations/catalog";
import { addDays, isDate } from "../time";
import { INTEGRATION_IDS, LAUNCH_TYPES, type IntegrationId, type LaunchType } from "../types";
import { askStructured } from "./claude";

export type QuickStart = {
  name: string;
  type: LaunchType;
  product: string;
  audience: string;
  goal: string;
  goalTarget: number | null;
  launchDate: string;
  link: string;
  channels: IntegrationId[];
};

/** Turns one or two sentences about a launch into a filled in launch setup. */
export async function quickStart(workspaceId: string, description: string, today: string): Promise<QuickStart> {
  const channels = INTEGRATION_IDS.filter(isChannel) as unknown as [IntegrationId, ...IntegrationId[]];
  const schema = z.object({
    name: z.string().describe("Short launch name, under 60 characters."),
    type: z.enum(LAUNCH_TYPES),
    product: z.string().describe("One or two sentences on what is launching, using only facts given."),
    audience: z.string().describe("Who it is for."),
    goal: z.string().describe("What counts as a good launch. Use the person's goal if given, otherwise a sensible one."),
    goalTarget: z.number().int().nullable().describe("The number in the goal, if there is one."),
    launchDate: z.string().describe("YYYY-MM-DD. If no date is given, use two weeks from today. For a growth push, the day it starts, usually today."),
    link: z.string().describe("The URL people should visit, if one was given. Otherwise empty."),
    channels: z.array(z.enum(channels)).describe("The tools that fit this launch and audience."),
  });
  const out = await askStructured({
    workspaceId,
    system:
      "You are Claude inside Ignita. Turn a short description of a launch into a launch setup. If the product is already live and they want more users rather than a launch, use the growth type. Use only facts the person gave; leave out anything you would have to invent. Do not use em dashes.",
    prompt: `Today is ${today}.\n\nTools available:\n${channels.map((c) => `- ${c}: ${CATALOG[c].name} (${CATALOG[c].category})`).join("\n")}\n\nDescription:\n${description.trim().slice(0, 2000)}`,
    schema,
    maxTokens: 8_000,
    effort: "low",
    purpose: "plan",
  });
  return {
    ...out,
    launchDate: isDate(out.launchDate) && out.launchDate >= today ? out.launchDate : out.type === "growth" ? today : addDays(today, 14),
    link: /^https?:\/\//.test(out.link) ? out.link : "",
    channels: [...new Set(out.channels)],
  };
}
