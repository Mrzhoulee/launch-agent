import { desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { launches, tasks } from "@/lib/db/schema";
import { getWorkspace } from "@/lib/store";
import { formatDay, localDate, relativeDays } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function LaunchesPage() {
  const db = await getDb();
  const workspace = await getWorkspace(db);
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

  return (
    <div className="max-w-[880px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-[30px] font-semibold tracking-tight">Launches</h1>
        <Link href="/launches/new" className="btn btn-ink">
          New launch
        </Link>
      </div>

      {rows.length === 0 ? (
        <p className="mt-6 max-w-[56ch] text-[15px] leading-relaxed text-slate">
          A launch is a date, a goal and the tools you use. The agent turns it into a day by day plan and starts drafting
          the night before each piece is due.
        </p>
      ) : (
        <ul className="mt-8">
          {rows.map(({ launch, total, drafted }) => {
            const done = Number(drafted ?? 0);
            const all = Number(total ?? 0);
            return (
              <li key={launch.id} className="border-t border-rule">
                <Link href={`/launches/${launch.id}`} className="group grid gap-2 py-5 sm:grid-cols-[minmax(0,1fr)_200px] sm:items-center">
                  <div className="min-w-0">
                    <p className="text-[17px] font-semibold group-hover:underline">{launch.name}</p>
                    <p className="mt-1 truncate text-[14px] text-slate">{launch.product}</p>
                  </div>
                  <div className="sm:text-right">
                    <p className="num text-[15px]">
                      {formatDay(launch.launchDate)}{" "}
                      <span className="text-slate">{relativeDays(today, launch.launchDate)}</span>
                    </p>
                    <p className="num mt-1 text-[13px] text-slate">
                      {launch.status === "paused" ? "Paused. " : ""}
                      {all === 0 ? "No plan yet" : `${done} of ${all} tasks drafted`}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
