import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import type { Db } from "../db";
import { actions, launches, links, prospects, tasks, type ProspectRow } from "../db/schema";
import { gotReply, ownDomain } from "../sales";
import { replyChance } from "../sales/score";
import { outreachNumbers, postNumbers, type Contacted, type SentPost, type SuccessNumbers } from "./numbers";

/** Reads what the success rate page counts: everyone written to from Sales, and every post that went out. */

export async function writtenTo(db: Db, workspaceId: string): Promise<{ p: ProspectRow; product: string | null; link: string | null }[]> {
  return db
    .select({ p: prospects, product: launches.name, link: launches.link })
    .from(prospects)
    .leftJoin(launches, eq(prospects.launchId, launches.id))
    .where(and(eq(prospects.workspaceId, workspaceId), isNotNull(prospects.sentAt)));
}

function contacted({ p, product, link }: { p: ProspectRow; product: string | null; link: string | null }): Contacted {
  return {
    channel: p.channel,
    kind: p.kind,
    fit: p.research.fit,
    chance: replyChance({ channel: p.channel, subject: p.subject, message: p.message, hook: p.research.hook, ownDomain: ownDomain(link ?? "") }).level,
    product: product ?? "Deleted product",
    sentAt: p.sentAt!,
    replied: gotReply(p),
    followUpsSent: p.followUpsSent,
    customer: p.stage === "won",
  };
}

/** Posts and emails from the plan that went out. Sales emails are counted as outreach, and calendar events are not something people click. */
async function sentPosts(db: Db, workspaceId: string): Promise<SentPost[]> {
  const [rows, tracked] = await Promise.all([
    db
      .select({ id: actions.id, tool: actions.integrationId, payload: actions.payload, result: actions.result, executedAt: actions.executedAt, title: tasks.title })
      .from(actions)
      .innerJoin(tasks, eq(actions.taskId, tasks.id))
      .where(and(eq(actions.workspaceId, workspaceId), eq(actions.status, "executed"), isNull(actions.prospectId), ne(actions.kind, "event"))),
    db.select({ code: links.code, actionId: links.actionId, clicks: links.clicks }).from(links).where(eq(links.workspaceId, workspaceId)),
  ]);
  return rows
    .filter((r) => r.executedAt && !r.result?.simulated)
    .map((r) => {
      // A link the founder took out of the draft was never seen, so it does not count as one nobody clicked.
      const body = JSON.stringify(r.payload);
      const mine = tracked.filter((l) => l.actionId === r.id && body.includes(`/r/${l.code}`));
      return { tool: r.tool, title: r.title, url: r.result?.url ?? null, sentAt: r.executedAt!, clicks: mine.length ? mine.reduce((n, l) => n + l.clicks, 0) : null };
    });
}

export async function successNumbers(db: Db, workspaceId: string, now = new Date()): Promise<SuccessNumbers> {
  const [people, posts] = await Promise.all([writtenTo(db, workspaceId), sentPosts(db, workspaceId)]);
  return { outreach: outreachNumbers(people.map(contacted), now), posts: postNumbers(posts) };
}
