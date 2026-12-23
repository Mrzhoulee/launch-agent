import { and, count, eq, gt, isNull } from "drizzle-orm";
import { appUrl } from "../config";
import type { Db } from "../db";
import { actions, workspaces, type Workspace } from "../db/schema";
import { postDiscord, postSlack, postTeams, postTelegram, type SlackSecrets } from "../integrations/chat";
import { waitingDrafts } from "../slack/drafts";
import { draftMessage } from "../slack/message";
import { slackButtonsReady } from "../slack/request";
import { getConnection, logActivity, readSecrets } from "../store";
import { canSendNow } from "./dispatch";
import { toolAllowed } from "../billing/usage";

export const ALERT_CHANNELS = ["slack", "teams", "discord", "telegram"] as const;

/** Drafts shown in Slack per run. The rest are counted in one line, so a big day does not flood the channel. */
const MOST_IN_SLACK = 10;

/**
 * Tells the team in chat when new drafts are waiting, so nobody has to open the app
 * to know. Stays quiet during quiet hours. Slack shows each draft with Approve and Deny
 * when the team signed in with Slack. Everywhere else it is one line per run.
 */
export async function sendApprovalAlert(db: Db, workspace: Workspace, now: Date = new Date()): Promise<boolean> {
  const channel = workspace.alertChannel;
  if (!channel || !(ALERT_CHANNELS as readonly string[]).includes(channel) || !toolAllowed(workspace, channel)) return false;
  if (!canSendNow(workspace, now).ok) return false;

  if (channel === "slack" && slackButtonsReady()) {
    const slack = readSecrets<SlackSecrets>(await getConnection(db, workspace.id, "slack"));
    if (slack?.teamId) return sendDraftsToSlack(db, workspace, slack.url, now);
  }

  const [row] = await db
    .select({ n: count() })
    .from(actions)
    .where(
      and(
        eq(actions.workspaceId, workspace.id),
        eq(actions.status, "pending"),
        workspace.lastAlertAt ? gt(actions.createdAt, workspace.lastAlertAt) : undefined,
      ),
    );
  const waiting = row?.n ?? 0;
  if (waiting === 0) return false;

  const connection = await getConnection(db, workspace.id, channel);
  const text = `Ignita: ${waiting} new ${waiting === 1 ? "draft needs" : "drafts need"} your OK. Review them here: ${appUrl()}/app`;
  try {
    if (channel === "telegram") {
      const s = readSecrets<{ botToken: string; chatId: string }>(connection);
      if (!s) return false;
      await postTelegram(s.botToken, s.chatId, text);
    } else {
      const s = readSecrets<{ url: string }>(connection);
      if (!s) return false;
      if (channel === "slack") await postSlack(s.url, text);
      if (channel === "teams") await postTeams(s.url, text);
      if (channel === "discord") await postDiscord(s.url, text);
    }
  } catch (err) {
    await logProblem(db, workspace, err, now);
    return false;
  }
  await db.update(workspaces).set({ lastAlertAt: now }).where(eq(workspaces.id, workspace.id));
  return true;
}

/** One message per new draft, with its buttons. */
async function sendDraftsToSlack(db: Db, workspace: Workspace, url: string, now: Date): Promise<boolean> {
  const before = workspace.lastAlertAt;
  const drafts = await waitingDrafts(db, workspace, before);
  if (drafts.length === 0) return false;
  // The time is moved before sending, so two runs at once never show a draft twice.
  const [mine] = await db
    .update(workspaces)
    .set({ lastAlertAt: now })
    .where(and(eq(workspaces.id, workspace.id), before ? eq(workspaces.lastAlertAt, before) : isNull(workspaces.lastAlertAt)))
    .returning({ id: workspaces.id });
  if (!mine) return false;

  let sent = 0;
  let failed = 0;
  let problem: unknown;
  for (const draft of drafts.slice(0, MOST_IN_SLACK)) {
    try {
      await postSlack(url, draftMessage(workspace, draft, { now }));
      sent++;
    } catch (err) {
      problem = err;
      // One refused draft should not stop the rest. A second failure means Slack itself has trouble.
      if (++failed === 2) break;
    }
  }
  if (problem) await logProblem(db, workspace, problem, now);
  if (sent === 0) {
    await db.update(workspaces).set({ lastAlertAt: before }).where(eq(workspaces.id, workspace.id));
    return false;
  }
  const rest = drafts.length - sent;
  if (rest > 0) {
    await postSlack(url, `${rest} more ${rest === 1 ? "draft is" : "drafts are"} waiting for you in Ignita: ${appUrl()}/app`).catch((err) => logProblem(db, workspace, err, now));
  }
  return true;
}

async function logProblem(db: Db, workspace: Workspace, err: unknown, now: Date): Promise<void> {
  await logActivity(db, {
    workspaceId: workspace.id,
    level: "warning",
    message: `Could not send the approval alert: ${err instanceof Error ? err.message : String(err)}`,
    at: now,
  });
}
