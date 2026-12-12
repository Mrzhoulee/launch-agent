import { and, count, eq, gt } from "drizzle-orm";
import { appUrl } from "../config";
import type { Db } from "../db";
import { actions, workspaces, type Workspace } from "../db/schema";
import { postDiscord, postSlack, postTeams, postTelegram } from "../integrations/chat";
import { getConnection, logActivity, readSecrets } from "../store";
import { canSendNow } from "./dispatch";
import { toolAllowed } from "../billing/usage";

export const ALERT_CHANNELS = ["slack", "teams", "discord", "telegram"] as const;

/**
 * Tells the team in chat when new drafts are waiting, so nobody has to open the app
 * to know. Sends at most one message per run and stays quiet during quiet hours.
 */
export async function sendApprovalAlert(db: Db, workspace: Workspace, now: Date = new Date()): Promise<boolean> {
  const channel = workspace.alertChannel;
  if (!channel || !(ALERT_CHANNELS as readonly string[]).includes(channel) || !toolAllowed(workspace, channel)) return false;
  if (!canSendNow(workspace, now).ok) return false;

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
    await logActivity(db, {
      workspaceId: workspace.id,
      level: "warning",
      message: `Could not send the approval alert: ${err instanceof Error ? err.message : String(err)}`,
      at: now,
    });
    return false;
  }
  await db.update(workspaces).set({ lastAlertAt: now }).where(eq(workspaces.id, workspace.id));
  return true;
}
