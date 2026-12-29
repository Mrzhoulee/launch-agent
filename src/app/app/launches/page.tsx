import { desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { latestScores } from "@/lib/agent/launch-score";
import { checklistProgress } from "@/lib/agent/launches";
import { requireWorkspace } from "@/lib/auth/session";
import { launches, tasks, type Launch } from "@/lib/db/schema";
import { GROWTH_DAYS, LAUNCH_TYPE_INFO } from "@/lib/launch-types";
import { addDays, formatDay, localDate, relativeDays } from "@/lib/time";

export const metadata: Metadata = { title: "Launches" };
export const dynamic = "force-dynamic";

export default async function LaunchesPage() {
  const { db, workspace } = await requireWorkspace();
  const today = localDate(new Date(), workspace.timezone);

  const rows = await db
    .select({
      launch: launches,
      total: sql<number>`count(${tasks.id})`,
      drafted: sql<number>`sum(case when ${tasks.status} = 'drafted' then 1 else 0 end)`,
    })
    .from(launches)
    .leftJoin(tasks, eq(tasks.launchId, launches.id))
    .where(eq(launches.workspaceId, workspace.id))
    .groupBy(launches.id)
    .orderBy(desc(launches.createdAt));

  const scores = await latestScores(db, workspace.id);
  const live = rows.filter((r) => r.launch.status !== "done");
  const archived = rows.filter((r) => r.launch.status === "done");

  return (
    <div className="max-w-[920px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-[30px] font-semibold tracking-tight">Launches</h1>
        <div className="flex gap-2">
          <Link href="/app/claude" className="btn btn-quiet">
            Ask Claude to set one up
          </Link>
          <Link href="/app/launches/new" className="btn btn-ink">
            New launch
          </Link>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="mt-6 max-w-[56ch] text-[15px] leading-relaxed text-slate">
          A launch is a date, a goal and the tools you use. Claude turns it into a day by day plan and a readiness checklist,
          then drafts every piece ahead of time.
        </p>
      ) : (
        <List rows={live} scores={scores} today={today} />
      )}

      {archived.length ? (
        <section className="mt-14">
          <h2 className="text-[18px] font-semibold tracking-tight">Archived</h2>
          <List rows={archived} scores={scores} today={today} />
        </section>
      ) : null}
    </div>
  );
}

function List({ rows, scores, today }: { rows: Array<{ launch: Launch; total: number; drafted: number }>; scores: Map<string, number>; today: string }) {
  return (
    <ul className="mt-6">
      {rows.map(({ launch, total, drafted }) => {
        const ready = checklistProgress(launch.checklist);
        return (
          <li key={launch.id} className="border-t border-rule">
            <Link href={`/app/launches/${launch.id}`} className="group grid gap-2 py-5 sm:grid-cols-[minmax(0,1fr)_230px] sm:items-center">
              <div className="min-w-0">
                <p className="text-[17px] font-semibold group-hover:underline">
                  {launch.name}
                  {launch.status === "paused" ? <span className="ml-2 text-[13px] font-semibold text-stop">Paused</span> : null}
                </p>
                <p className="mt-1 truncate text-[14px] text-slate">
                  {LAUNCH_TYPE_INFO[launch.type].label}. {launch.product}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="num text-[15px]">
                  {launch.type === "growth" ? (
                    <>
                      {formatDay(launch.launchDate)} <span className="text-slate">to {formatDay(addDays(launch.launchDate, GROWTH_DAYS - 1))}</span>
                    </>
                  ) : (
                    <>
                      {formatDay(launch.launchDate)} <span className="text-slate">{relativeDays(today, launch.launchDate)}</span>
                    </>
                  )}
                </p>
                <p className="num mt-1 text-[13px] text-slate">
                  {Number(total) === 0 ? "No plan yet" : `${Number(drafted ?? 0)} of ${Number(total)} drafted`}
                  {ready.total ? `, ${ready.done} of ${ready.total} ready` : ""}
                </p>
                {scores.has(launch.id) ? <p className="num mt-1 text-[13px] text-slate">Success rate {scores.get(launch.id)} out of 100</p> : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
