import { eq } from "drizzle-orm";
import { approveDraft, denyDraft } from "../agent/decide";
import { canSendNow } from "../agent/dispatch";
import { appUrl } from "../config";
import { getDb, type Db } from "../db";
import { users, type Action, type Workspace } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import type { SlackSecrets } from "../integrations/chat";
import { requestJson } from "../integrations/http";
import { getConnection, readSecrets } from "../store";
import { formatDayTime } from "../time";
import { findDraft } from "./drafts";
import { decidedMessage, draftMessage, draftVersion, noteMessage, type Draft, type SlackMessage } from "./message";
import { linkToken, personFor } from "./people";
import type { Click } from "./request";

/** What happens when someone presses Approve or Deny in Slack. */

/** Either the message itself changes for everyone, or only the person who pressed sees a note. */
export type Answer = { replace: SlackMessage } | { whisper: SlackMessage };

/** Slack refuses a longer link on a button. */
const LONGEST_LINK = 3000;

export async function handleClick(db: Db, click: Click, now = new Date()): Promise<Answer> {
  const found = await findDraft(db, click.draftId);
  if (!found) return { replace: noteMessage("This draft is no longer in Ignita.") };
  const { workspace, draft } = found;

  // Anyone can put any draft id on a button in their own Slack, so the tap must come from the Slack this team connected.
  const slack = readSecrets<SlackSecrets>(await getConnection(db, workspace.id, "slack"));
  if (!slack?.teamId || slack.teamId !== click.teamId) {
    return { whisper: noteMessage("This can only be approved in the Slack it was sent to, or in Ignita.") };
  }
  const person = await personFor(db, workspace.id, click.slackId);
  if (!person) {
    const token = linkToken({ workspaceId: workspace.id, slackId: click.slackId, slackName: click.slackName });
    return {
      whisper: noteMessage(`Only people on the ${workspace.name} team in Ignita can approve this. If you are on the team, link your account once.`, {
        text: "Link my account",
        url: `${appUrl()}/slack/link?token=${encodeURIComponent(token)}`,
      }),
    };
  }

  if (draft.action.status !== "pending") return { replace: await decided(db, workspace, draft, now) };
  if (draftVersion(draft.action) !== click.version) {
    return { replace: draftMessage(workspace, draft, { now, note: "This changed in Ignita after it was posted here. This is the latest version." }) };
  }

  if (click.kind === "deny") await denyDraft(db, draft.action, person.id);
  else await approveDraft(db, workspace, person.id, draft.action);
  // Read it again: it may have gone out, failed, or been decided by someone else a moment earlier.
  const after = (await findDraft(db, click.draftId))?.draft ?? draft;
  if (after.action.status === "pending") return { replace: draftMessage(workspace, after, { now }) };
  return { replace: await decided(db, workspace, after, now) };
}

async function decided(db: Db, workspace: Workspace, draft: Draft, now: Date): Promise<SlackMessage> {
  const { action } = draft;
  const [who] = action.decidedBy ? await db.select({ name: users.name }).from(users).where(eq(users.id, action.decidedBy)).limit(1) : [];
  const by = who ? ` by ${who.name}` : "";
  if (action.status === "rejected") return decidedMessage(draft, `Denied${by}. It will not go out.`);
  const { line, next } = outcome(workspace, draft, now);
  return decidedMessage(draft, `Approved${by}${line}`, next);
}

function outcome(workspace: Workspace, { action, youPost }: Draft, now: Date): { line: string; next?: { text: string; url: string } } {
  const tool = CATALOG[action.integrationId].name;
  const ignita = { text: "Open in Ignita", url: `${appUrl()}/app` };
  switch (action.status) {
    case "failed":
      return { line: `, but it did not go out. ${action.error ?? ""}`.trimEnd(), next: ignita };
    case "executing":
      return { line: ". It is going out now." };
    case "executed": {
      const { handoffUrl, url, note } = action.result ?? {};
      if (handoffUrl) {
        const fits = handoffUrl.length <= LONGEST_LINK;
        return { line: `. Now post it in ${tool}.`, next: fits ? { text: `Open ${tool}`, url: handoffUrl } : ignita };
      }
      return { line: `. ${note ?? "It went out."}`, next: url && url.length <= LONGEST_LINK ? { text: "See it", url } : undefined };
    }
    default: {
      if (action.scheduledFor > now) {
        const when = formatDayTime(action.scheduledFor, workspace.timezone);
        return { line: youPost ? `. On ${when} it will be in Ignita, ready for you to post in ${tool}.` : `. Goes out ${when}.` };
      }
      const gate = canSendNow(workspace, now);
      if (gate.ok) return { line: ". It goes out in a few minutes." };
      return { line: gate.reason === "paused" ? ". The agent is paused, so it goes out when you resume it in Ignita." : ". It goes out when quiet hours end." };
    }
  }
}

/** Handles a tap and tells Slack what to show. Runs after Slack got its quick answer, so it never throws. */
export async function answerClick(click: Click): Promise<void> {
  let answer: Answer;
  try {
    answer = await handleClick(await getDb(), click);
  } catch (err) {
    console.error("A tap in Slack failed", err);
    answer = { whisper: noteMessage("Ignita could not do that just now. Try again in a minute, or open Ignita.", { text: "Open in Ignita", url: `${appUrl()}/app` }) };
  }
  const body = "replace" in answer ? { replace_original: true, ...answer.replace } : { response_type: "ephemeral", replace_original: false, ...answer.whisper };
  await requestJson("Slack", click.responseUrl, { body }).catch((err) => console.error("Could not update the message in Slack", err));
}
