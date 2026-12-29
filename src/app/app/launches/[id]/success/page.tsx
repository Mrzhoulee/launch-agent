import { and, count, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listLaunchScores, NOTES_MAX, scoreBlocked } from "@/lib/agent/launch-score";
import { scoreWord } from "@/lib/agent/launch-score-info";
import { requireWorkspace } from "@/lib/auth/session";
import { launches, tasks } from "@/lib/db/schema";
import { formatDayTime, localDate } from "@/lib/time";
import { ScoreForm } from "@/components/launch-score";
import { LaunchScoreView } from "@/components/launch-score-report";

export const metadata: Metadata = { title: "Success rate" };
export const dynamic = "force-dynamic";

export default async function LaunchSuccessPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) notFound();
  const [scores, [steps]] = await Promise.all([listLaunchScores(db, launch.id), db.select({ n: count() }).from(tasks).where(eq(tasks.launchId, launch.id))]);
  const [latest, previous] = scores;
  const blocked = scoreBlocked(launch, steps?.n ?? 0, localDate(new Date(), workspace.timezone));
  const form = <ScoreForm launchId={launch.id} notes={latest?.report.notes ?? ""} notesMax={NOTES_MAX} blocked={blocked} again={Boolean(latest)} />;

  return (
    <div className="max-w-[820px]">
      <Link href={`/app/launches/${launch.id}`} className="text-[14px] text-slate hover:text-ink">
        {launch.name}
      </Link>
      <h1 className="mt-3 text-[30px] font-semibold tracking-tight">Success rate</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">
        How likely this launch is to reach its goal: {launch.goal}
      </p>

      {latest ? (
        <>
          <p className="num mt-6 mb-4 text-[13px] text-slate">Scored {formatDayTime(latest.createdAt, workspace.timezone)}</p>
          <LaunchScoreView launchId={launch.id} report={latest.report} before={previous?.report.score} />
          <section aria-labelledby="again-heading" className="mt-10">
            <h2 id="again-heading" className="mb-4 text-[20px] font-semibold tracking-tight">
              Fixed something?
            </h2>
            {form}
          </section>
          {scores.length > 1 ? (
            <section aria-labelledby="earlier-heading" className="mt-10">
              <h2 id="earlier-heading" className="text-[16px] font-semibold">
                Earlier scores
              </h2>
              <ul className="num mt-2 space-y-1 text-[14px] text-slate">
                {scores.slice(1).map((s) => (
                  <li key={s.id}>
                    <span className="font-semibold text-ink">{s.report.score}</span> out of 100, {scoreWord(s.report.score).toLowerCase()}, {formatDayTime(s.createdAt, workspace.timezone)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <>
          <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-slate">
            Claude checks the need, the offer, your reach, the plan and the goal, then says what to fix before you start. It is an honest opinion, not a promise.
          </p>
          <div className="mt-6">{form}</div>
        </>
      )}
    </div>
  );
}
