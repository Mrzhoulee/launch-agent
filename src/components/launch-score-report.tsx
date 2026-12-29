import Link from "next/link";
import { fixFirst, LAUNCH_CHECK_INFO, scoreWord } from "@/lib/agent/launch-score-info";
import { scoreTone } from "@/lib/agent/scan-info";
import type { LaunchScoreReport } from "@/lib/types";
import { ScoreRing } from "./scan-report";

const TONE_TEXT = { good: "text-go", fair: "text-[#a86a12]", poor: "text-stop" } as const;
const TONE_BAR = { good: "bg-go", fair: "bg-dawn", poor: "bg-stop" } as const;

/** The score, the verdict and the biggest risk. Says plainly that it is an opinion. */
export function ScoreHead({ report, before, size = 132 }: { report: LaunchScoreReport; before?: number; size?: number }) {
  const moved = before === undefined ? 0 : report.score - before;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <ScoreRing score={report.score} size={size} />
      <div className="min-w-0 flex-[1_1_280px]">
        <p className={`text-[14px] font-semibold ${TONE_TEXT[scoreTone(report.score)]}`}>
          {scoreWord(report.score)}
          {moved !== 0 ? (
            <span className="num ml-2 font-normal text-slate">
              {moved > 0 ? "Up" : "Down"} {Math.abs(moved)} from {before}
            </span>
          ) : null}
        </p>
        <p className="mt-1 text-[19px] leading-snug font-semibold text-balance">{report.verdict}</p>
        <p className="mt-2 text-[14.5px] leading-relaxed text-slate">
          <span className="font-semibold text-ink">Biggest risk: </span>
          {report.biggestRisk}
        </p>
      </div>
    </div>
  );
}

/** What to fix first, then every check with its reason, then what Claude knew. */
export function LaunchScoreView({ launchId, report, before }: { launchId: string; report: LaunchScoreReport; before?: number }) {
  const fixes = fixFirst(report.checks);
  return (
    <div>
      <ScoreHead report={report} before={before} />
      <p className="mt-4 text-[13.5px] leading-relaxed text-slate">
        This is Claude&apos;s opinion before you start, not a measured number. The score is the average of the {report.checks.length} checks below.
      </p>

      {fixes.length ? (
        <section aria-labelledby="fix-heading" className="mt-10">
          <h2 id="fix-heading" className="text-[20px] font-semibold tracking-tight">
            Fix these first
          </h2>
          <ol className="mt-4 grid gap-3">
            {fixes.map((c) => {
              const info = LAUNCH_CHECK_INFO[c.id];
              const where = info.where?.(launchId);
              return (
                <li key={c.id} className="rounded-[10px] border border-rule bg-white px-5 py-4">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-[14px] text-slate">
                    <span>{info.label}</span>
                    <span className="num">Up to {c.upTo} points</span>
                  </p>
                  <p className="mt-1 text-[16px] leading-relaxed font-medium">{c.fix}</p>
                  {where ? (
                    <Link href={where.href} className="mt-2 inline-block text-[14px] font-medium underline underline-offset-4">
                      {where.label}
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      <section aria-labelledby="checks-heading" className="mt-10">
        <h2 id="checks-heading" className="text-[20px] font-semibold tracking-tight">
          Why this score
        </h2>
        <ul className="mt-3 divide-y divide-rule border-y border-rule">
          {report.checks.map((c) => {
            const tone = scoreTone(c.score, 10);
            const info = LAUNCH_CHECK_INFO[c.id];
            return (
              <li key={c.id} className="py-4">
                <div className="flex items-center gap-3">
                  <span className="w-[132px] shrink-0 text-[15px] font-semibold sm:w-[150px]">{info.label}</span>
                  <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-rule" aria-hidden="true">
                    <span className={`absolute inset-y-0 left-0 rounded-full ${TONE_BAR[tone]}`} style={{ width: `${c.score * 10}%` }} />
                  </span>
                  <span className={`num w-12 shrink-0 text-right text-[15px] font-semibold ${TONE_TEXT[tone]}`}>{c.score}/10</span>
                </div>
                <p className="mt-1.5 text-[13px] text-slate">{info.question}</p>
                <p className="mt-1 text-[14.5px] leading-relaxed">{c.why}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="facts-heading" className="mt-10">
        <h2 id="facts-heading" className="text-[20px] font-semibold tracking-tight">
          What Claude looked at
        </h2>
        <ul className="mt-3 space-y-1.5 text-[14.5px] leading-relaxed text-slate">
          {report.facts.map((f, i) => (
            <li key={i} className="ml-4 list-disc break-words">
              {f}
            </li>
          ))}
          <li className="ml-4 list-disc break-words">{report.notes ? `You said: ${report.notes}` : "You did not add followers, users or customers"}</li>
        </ul>
      </section>
    </div>
  );
}
