"use server";

import { getSession } from "@/lib/auth/session";
import { LINK_EXPIRED, linkPerson, notOnTeam, readLinkToken, SIGN_IN_FIRST, teamForLink } from "@/lib/slack/people";

/** A teammate says the Slack person on their private link is them, so they can approve from Slack. */
export async function linkSlackAction(token: string): Promise<{ error?: string }> {
  const session = await getSession();
  if (!session) return { error: SIGN_IN_FIRST };
  const who = readLinkToken(String(token ?? ""));
  const team = who ? await teamForLink(session.db, who.workspaceId, session.user.id) : null;
  if (!who || !team) return { error: LINK_EXPIRED };
  if (!team.onTeam) return { error: notOnTeam(team) };
  await linkPerson(session.db, { workspaceId: who.workspaceId, slackId: who.slackId, userId: session.user.id });
  return {};
}
