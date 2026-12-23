import { after } from "next/server";
import { answerClick } from "@/lib/slack/click";
import { fromSlack, readClick } from "@/lib/slack/request";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Slack calls this when someone presses a button in a message from Ignita. In the Slack app, under
 * Interactivity & Shortcuts, set the Request URL to <APP_URL>/api/slack/interactions, and set
 * SLACK_SIGNING_SECRET from Basic Information.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!fromSlack(req.headers, raw)) return new Response("Signature check failed.", { status: 401 });
  const click = readClick(raw);
  // Slack shows an error unless it hears back within 3 seconds, and sending can take longer. The message is updated after.
  if (click) after(() => answerClick(click));
  return new Response(null, { status: 200 });
}
