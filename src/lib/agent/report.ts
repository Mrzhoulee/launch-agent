import { asc, eq } from "drizzle-orm";
import type { Db } from "../db";
import { actions, goalEntries, links, tasks, type GoalEntry, type Launch } from "../db/schema";
import type { IntegrationId } from "../types";

export type ChannelRow = { channel: IntegrationId; drafted: number; sent: number; skipped: number; failed: number; clicks: number };

export type LaunchReport = {
  tasks: { total: number; planned: number; drafted: number; removed: number };
  items: { drafted: number; waiting: number; scheduled: number; sent: number; skipped: number; failed: number; edited: number; autoApproved: number };
  onTimeRate: number | null;
  clicks: number;
  channels: ChannelRow[];
  goal: { total: number; target: number | null; series: Array<{ date: string; total: number }>; entries: GoalEntry[] };
};

/** Everything the launch report shows, computed from the launch's tasks, drafts, links and goal log. */
export async function launchReport(db: Db, launch: Launch): Promise<LaunchReport> {
  const [taskRows, actionRows, linkRows, entries] = await Promise.all([
    db.select({ status: tasks.status }).from(tasks).where(eq(tasks.launchId, launch.id)),
    db.select().from(actions).where(eq(actions.launchId, launch.id)),
    db.select().from(links).where(eq(links.launchId, launch.id)),
    db.select().from(goalEntries).where(eq(goalEntries.launchId, launch.id)).orderBy(asc(goalEntries.date)),
  ]);

  const byChannel = new Map<IntegrationId, ChannelRow>();
  const row = (channel: IntegrationId) => {
    let r = byChannel.get(channel);
    if (!r) {
      r = { channel, drafted: 0, sent: 0, skipped: 0, failed: 0, clicks: 0 };
      byChannel.set(channel, r);
    }
    return r;
  };

  let onTime = 0;
  let executed = 0;
  for (const a of actionRows) {
    const r = row(a.integrationId);
    r.drafted++;
    if (a.status === "executed") {
      r.sent++;
      executed++;
      if (a.executedAt && a.executedAt.getTime() - a.scheduledFor.getTime() <= 60 * 60_000) onTime++;
    }
    if (a.status === "rejected") r.skipped++;
    if (a.status === "failed") r.failed++;
  }
  for (const l of linkRows) row(l.channel).clicks += l.clicks;

  // Daily values add up to a running total.
  let running = 0;
  const totals = new Map<string, number>();
  for (const e of entries) {
    if (e.source === "manual") running += e.value;
    else running = Math.max(running, e.value);
    totals.set(e.date, running);
  }

  const count = (s: string) => actionRows.filter((a) => a.status === s).length;
  return {
    tasks: {
      total: taskRows.length,
      planned: taskRows.filter((t) => t.status === "planned").length,
      drafted: taskRows.filter((t) => t.status === "drafted").length,
      removed: taskRows.filter((t) => t.status === "skipped").length,
    },
    items: {
      drafted: actionRows.length,
      waiting: count("pending"),
      scheduled: count("approved"),
      sent: count("executed"),
      skipped: count("rejected"),
      failed: count("failed"),
      edited: actionRows.filter((a) => a.edited).length,
      autoApproved: actionRows.filter((a) => a.decidedAt && !a.decidedBy && a.status !== "rejected").length,
    },
    onTimeRate: executed ? onTime / executed : null,
    clicks: linkRows.reduce((sum, l) => sum + l.clicks, 0),
    channels: [...byChannel.values()].sort((a, b) => b.drafted - a.drafted),
    goal: {
      total: running,
      target: launch.goalTarget,
      series: [...totals.entries()].map(([date, total]) => ({ date, total })),
      entries,
    },
  };
}
