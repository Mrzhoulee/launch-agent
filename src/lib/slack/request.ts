import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { hostAllowed } from "../integrations/http";

/** Checks that a tap really comes from Slack, and reads who pressed what. */

const FIVE_MINUTES = 300;

/** Buttons need Slack's signing secret to prove a tap is real. Without it, none are sent and every tap is refused. */
export function slackButtonsReady(): boolean {
  return Boolean(signingSecret());
}

function signingSecret(): string | undefined {
  return process.env.SLACK_SIGNING_SECRET?.trim() || undefined;
}

/** Slack signs each request with the app's signing secret. The time is signed too, so an old request cannot be sent again. */
export function fromSlack(headers: Headers, raw: string, now = new Date()): boolean {
  const secret = signingSecret();
  const sentAt = headers.get("x-slack-request-timestamp") ?? "";
  if (!secret || !/^\d+$/.test(sentAt)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(sentAt)) > FIVE_MINUTES) return false;
  const expected = Buffer.from(`v0=${createHmac("sha256", secret).update(`v0:${sentAt}:${raw}`).digest("hex")}`);
  const given = Buffer.from(headers.get("x-slack-signature") ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type Click = {
  kind: "approve" | "deny";
  draftId: string;
  /** The draft as it was when this button was made. */
  version: string;
  /** The Slack workspace the message is in. */
  teamId: string;
  /** The person, with their own Slack workspace, like T1:U1. */
  slackId: string;
  slackName: string;
  /** Where to answer. Good for 30 minutes. */
  responseUrl: string;
};

const shape = z.object({
  type: z.literal("block_actions"),
  team: z.object({ id: z.string().min(1) }),
  user: z.object({ id: z.string().min(1), username: z.string().optional(), name: z.string().optional(), team_id: z.string().optional() }),
  response_url: z.string(),
  actions: z.array(z.object({ action_id: z.string(), value: z.string().optional() })).min(1),
});

/** Null for anything that is not Approve or Deny on a draft, like the Open in Ignita button. */
export function readClick(raw: string): Click | null {
  let json: unknown;
  try {
    json = JSON.parse(new URLSearchParams(raw).get("payload") ?? "");
  } catch {
    return null;
  }
  const parsed = shape.safeParse(json);
  if (!parsed.success) return null;
  const { team, user, response_url, actions } = parsed.data;
  const { action_id, value } = actions[0]!;
  const target = /^([\w-]+)\.([0-9a-f]{16})$/.exec(value ?? "");
  if ((action_id !== "approve" && action_id !== "deny") || !target || !hostAllowed(response_url, ["hooks.slack.com"])) return null;
  return {
    kind: action_id,
    draftId: target[1]!,
    version: target[2]!,
    teamId: team.id,
    slackId: `${user.team_id || team.id}:${user.id}`,
    slackName: user.username || user.name || "",
    responseUrl: response_url,
  };
}
