import { and, asc, eq, lt } from "drizzle-orm";
import type { StripeSubscription } from "./billing/stripe";
import { PLANS, type PlanId } from "./billing/plans";
import { appUrl } from "./config";
import type { Db } from "./db";
import { launches, memberships, ownerAlerts, users, type Launch, type User, type Workspace } from "./db/schema";
import { hostAllowed } from "./integrations/http";
import { LAUNCH_TYPE_INFO } from "./launch-types";
import { formatDay } from "./time";

/**
 * Messages to the owner's own Slack when someone signs up, starts their first launch or pays,
 * so the owner can write to them while they are still setting up. Off until
 * SIGNUPS_SLACK_WEBHOOK_URL is set. A problem here is logged and never reaches the person.
 */

const GIVE_UP_MS = 4000;

function slackLink(): string | null {
  const url = process.env.SIGNUPS_SLACK_WEBHOOK_URL?.trim();
  return url && hostAllowed(url, ["hooks.slack.com"]) ? url : null;
}

/** Slack reads &, < and > as its own codes, so a name like <!channel> would alert everyone. A line break could fake a line. */
function plain(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Sends one message per event. The row is taken before sending, so events arriving together send one. */
async function sendOnce(db: Db, id: string, lines: string[]): Promise<void> {
  const url = slackLink();
  if (!url) return;
  try {
    const [first] = await db.insert(ownerAlerts).values({ id, sentAt: new Date() }).onConflictDoNothing().returning({ id: ownerAlerts.id });
    if (!first) return;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: lines.join("\n") }),
        signal: AbortSignal.timeout(GIVE_UP_MS),
      });
      if (!res.ok) throw new Error(`Slack returned ${res.status}`);
    } catch (err) {
      await db.delete(ownerAlerts).where(eq(ownerAlerts.id, id));
      throw err;
    }
  } catch (err) {
    console.error(`Could not tell Slack about ${id}`, err instanceof Error ? err.message : err);
  }
}

export async function alertSignup(db: Db, who: { user: User; workspace: Workspace; google?: boolean; team?: boolean }): Promise<void> {
  const { user, workspace, google, team } = who;
  const name = `*${plain(user.name)}*`;
  await sendOnce(db, `signup:${user.id}`, [
    team ? `${name} joined the ${plain(workspace.name)} team` : `${name} signed up${google ? " with Google" : ""}`,
    // Google gives only an email, so the company is a copy of the name until they change it.
    ...(team || workspace.name === user.name ? [] : [`Company: ${plain(workspace.name)}`]),
    `Email: ${plain(user.email)}`,
    `<${appUrl()}/app/online|See who is online>`,
  ]);
}

/** Call after a launch is planned. Quiet when the workspace has an older launch. */
export async function alertFirstLaunch(db: Db, workspace: Workspace, launch: Launch, userId?: string | null): Promise<void> {
  if (!slackLink()) return;
  const [older] = await db
    .select({ id: launches.id })
    .from(launches)
    .where(and(eq(launches.workspaceId, workspace.id), lt(launches.createdAt, launch.createdAt)))
    .limit(1);
  if (older) return;
  await sendOnce(db, `launch:${workspace.id}`, [
    `*${plain(workspace.name)}* started their first launch`,
    `${LAUNCH_TYPE_INFO[launch.type].label}: ${plain(launch.name)}, ${formatDay(launch.launchDate)}`,
    ...(launch.link ? [`Link: ${plain(launch.link)}`] : []),
    ...(await by(db, workspace.id, userId)),
  ]);
}

/** Call when a workspace gets a new subscription. Waits for one that is paid or in its free months. */
export async function alertPaid(db: Db, workspace: Workspace, sub: StripeSubscription, plan: PlanId): Promise<void> {
  if (!slackLink() || (sub.status !== "active" && sub.status !== "trialing")) return;
  const interval = sub.items?.data?.[0]?.price?.recurring?.interval;
  const months = sub.status === "trialing" ? Number(sub.metadata?.freeMonths ?? 0) : 0;
  await sendOnce(db, `paid:${sub.id}`, [
    [
      `*${plain(workspace.name)}* started the ${PLANS[plan].name} plan`,
      interval === "month" ? ", paid monthly" : interval === "year" ? ", paid yearly" : "",
      months > 0 ? ` after ${months} free ${months === 1 ? "month" : "months"}` : "",
    ].join(""),
    ...(await by(db, workspace.id)),
  ]);
}

/** The person to write to: whoever did it, or the workspace's owner. */
async function by(db: Db, workspaceId: string, userId?: string | null): Promise<string[]> {
  const [person] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .where(and(eq(memberships.workspaceId, workspaceId), userId ? eq(users.id, userId) : eq(memberships.role, "owner")))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  return person ? [`By: ${plain(person.name)}, ${plain(person.email)}`] : [];
}
