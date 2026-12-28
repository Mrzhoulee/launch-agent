import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { launchReport } from "@/lib/agent/report";
import { requireWorkspace } from "@/lib/auth/session";
import { launches } from "@/lib/db/schema";
import { CATALOG } from "@/lib/integrations/catalog";
import { isConnected, listConnections } from "@/lib/store";
import { formatDay, localDate } from "@/lib/time";
import { GOAL_SOURCES } from "@/lib/types";
import { appUrl } from "@/lib/config";
import { featureUnlocked, launchedFriends, unlockMessage } from "@/lib/referrals";
import { GoalTracker } from "@/components/goal-tracker";
import { RecapShare } from "@/components/recap-share";
import { ToolChip } from "@/components/tool-chip";

export const metadata: Metadata = { title: "Launch report" };
export const dynamic = "force-dynamic";

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) notFound();
  const [report, connections, friends] = await Promise.all([launchReport(db, launch), listConnections(db, workspace.id), launchedFriends(db, workspace.id)]);
  const recapUrl = launch.recapToken ? `${appUrl()}/recap/${launch.recapToken}` : null;
  const headline = `Our ${launch.name} launch: ${report.items.sent.toLocaleString("en-US")} posts and emails sent${report.clicks ? `, ${report.clicks.toLocaleString("en-US")} clicks` : ""}. Planned and run with Ignita.`;
  const pct = (n: number | null) => (n === null ? "None sent yet" : `${Math.round(n * 100)}%`);

  return (
    <div className="max-w-[1000px]">
      <Link href={`/app/launches/${launch.id}`} className="text-[14px] text-slate hover:text-ink">
        {launch.name}
      </Link>
      <h1 className="mt-3 text-[30px] font-semibold tracking-tight">Launch report</h1>
      <p className="mt-1 text-[15px] text-slate">Launch day {formatDay(launch.launchDate)}</p>

      <dl className="mt-8 grid grid-cols-2 gap-6 border-y border-rule py-6 sm:grid-cols-4">
        <Stat label="Items sent" value={report.items.sent} />
        <Stat label="Clicks on tracked links" value={report.clicks} />
        <Stat label="Sent on time" value={pct(report.onTimeRate)} />
        <Stat label="Waiting for you" value={report.items.waiting} />
        <Stat label="Drafted by Claude" value={report.items.drafted} />
        <Stat label="Edited before approval" value={report.items.edited} />
        <Stat label="Skipped" value={report.items.skipped} />
        <Stat label="Approved by your rules" value={report.items.autoApproved} />
      </dl>

      <div className="mt-8">
        <RecapShare
          launchId={launch.id}
          url={recapUrl}
          unlocked={featureUnlocked(workspace, "recap", friends)}
          lockedText={unlockMessage("recap")}
          headline={headline}
        />
      </div>

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-labelledby="channels-heading">
          <h2 id="channels-heading" className="text-[20px] font-semibold tracking-tight">
            By tool
          </h2>
          {report.channels.length === 0 ? (
            <p className="mt-3 text-[15px] text-slate">Nothing drafted yet.</p>
          ) : (
            <table className="mt-4 w-full text-left text-[14px]">
              <thead>
                <tr className="border-b border-ink text-slate">
                  <th className="py-2 font-medium">Tool</th>
                  <th className="py-2 text-right font-medium">Drafted</th>
                  <th className="py-2 text-right font-medium">Sent</th>
                  <th className="py-2 text-right font-medium">Skipped</th>
                  <th className="py-2 text-right font-medium">Clicks</th>
                </tr>
              </thead>
              <tbody>
                {report.channels.map((c) => (
                  <tr key={c.channel} className="border-b border-rule">
                    <td className="py-2.5">
                      <ToolChip id={c.channel} />
                    </td>
                    <td className="num py-2.5 text-right">{c.drafted}</td>
                    <td className="num py-2.5 text-right">{c.sent}</td>
                    <td className="num py-2.5 text-right">{c.skipped}</td>
                    <td className="num py-2.5 text-right font-semibold">{c.clicks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-[13px] leading-relaxed text-slate">
            Clicks count visits through the tracked links Claude puts in each draft. Every link carries UTM tags for{" "}
            {launch.link ? new URL(launch.link).hostname : "your site"}, so your analytics show the same split.
            {launch.link ? "" : " Add a launch link to turn tracking on."}
          </p>
          {report.channels.some((c) => c.failed) ? (
            <p className="mt-2 text-[13px] text-stop">
              Some items failed: {report.channels.filter((c) => c.failed).map((c) => CATALOG[c.channel].name).join(", ")}. Retry them from the queue.
            </p>
          ) : null}
        </section>

        <GoalTracker
          launchId={launch.id}
          goal={launch.goal}
          target={report.goal.target}
          total={report.goal.total}
          series={report.goal.series}
          entries={report.goal.entries.map((e) => ({ id: e.id, date: e.date, value: e.value, source: e.source }))}
          today={localDate(new Date(), workspace.timezone)}
          sources={GOAL_SOURCES.filter((id) => isConnected(connections.get(id)))}
        />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <dt className="text-[13px] text-slate">{label}</dt>
      <dd className="num mt-1 text-[24px] font-semibold tracking-tight">{typeof value === "number" ? value.toLocaleString("en-US") : value}</dd>
    </div>
  );
}
