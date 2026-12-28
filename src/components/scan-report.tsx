import { SCAN_CHECK_INFO, scoreTone } from "@/lib/agent/scan-info";
import type { ScanReport } from "@/lib/types";

const TONE_TEXT = { good: "text-go", fair: "text-[#a86a12]", poor: "text-stop" } as const;
const TONE_BAR = { good: "bg-go", fair: "bg-dawn", poor: "bg-stop" } as const;
const TONE_STROKE = { good: "#2d6a4f", fair: "#f2b562", poor: "#a3422e" } as const;
const TONE_WORD = { good: "Strong", fair: "Needs work", poor: "Weak" } as const;

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The overall score as a ring, out of 100. */
export function ScoreRing({ score, size = 132 }: { score: number; size?: number }) {
  const tone = scoreTone(score);
  const r = 52;
  const len = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`Score ${score} out of 100`} className="shrink-0">
      <circle cx="60" cy="60" r={r} fill="none" stroke="#d8dcd5" strokeWidth="10" />
      <circle
        cx="60"
        cy="60"
        r={r}
        fill="none"
        stroke={TONE_STROKE[tone]}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${(len * score) / 100} ${len}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="62" textAnchor="middle" dominantBaseline="middle" className="num" fontSize="34" fontWeight="600" fill="#141b24">
        {score}
      </text>
      <text x="60" y="88" textAnchor="middle" fontSize="11" fill="#59636e">
        out of 100
      </text>
    </svg>
  );
}

/**
 * The scan report: the overall score, the honest verdict, and each check with its
 * score, what the page shows, the feedback and one fix. Compact leaves out the detail
 * under each check, for the launch setup.
 */
export function ScanReportView({ report, compact = false }: { report: ScanReport; compact?: boolean }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-5">
        <ScoreRing score={report.score} size={compact ? 104 : 132} />
        <div className="min-w-0 flex-[1_1_280px]">
          <p className={`text-[13px] font-semibold tracking-wide uppercase ${TONE_TEXT[scoreTone(report.score)]}`}>{TONE_WORD[scoreTone(report.score)]}</p>
          <p className={`mt-1 leading-snug font-semibold text-balance ${compact ? "text-[17px]" : "text-[20px]"}`}>{report.verdict}</p>
          <p className="mt-2 text-[14px] leading-relaxed text-slate">
            <span className="font-semibold text-ink">Biggest risk: </span>
            {report.biggestRisk}
          </p>
        </div>
      </div>

      <ul className="mt-6 divide-y divide-rule border-y border-rule">
        {report.checks.map((c) => {
          const tone = scoreTone(c.score, 10);
          const info = SCAN_CHECK_INFO[c.id];
          return (
            <li key={c.id} className={compact ? "py-3" : "py-4"}>
              <div className="flex items-center gap-3">
                <span className="w-[132px] shrink-0 text-[15px] font-semibold sm:w-[150px]">{info.label}</span>
                <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-rule" aria-hidden="true">
                  <span className={`absolute inset-y-0 left-0 rounded-full ${TONE_BAR[tone]}`} style={{ width: `${Math.max(4, c.score * 10)}%` }} />
                </span>
                <span className={`num w-12 shrink-0 text-right text-[15px] font-semibold ${TONE_TEXT[tone]}`}>{c.score}/10</span>
              </div>
              {compact ? (
                <p className="mt-1.5 text-[14px] leading-relaxed text-slate">{c.feedback}</p>
              ) : (
                <div className="mt-2 space-y-1.5 text-[14.5px] leading-relaxed sm:pl-[162px]">
                  <p className="text-[13px] text-slate">{info.question}</p>
                  <p>
                    <span className="font-semibold">On the page: </span>
                    {c.found}
                  </p>
                  <p>{c.feedback}</p>
                  <p className="rounded-md bg-dawn/15 px-3 py-2">
                    <span className="font-semibold">Fix: </span>
                    {c.fix}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="mt-3 text-[13px] leading-relaxed text-slate">
        The score is the average of the {report.checks.length} checks. Claude scored only what {host(report.url)} shows
        {report.thin ? ", and the page had very little text it could read, so some checks may be low for that reason" : ""}. &ldquo;Where buyers are&rdquo; is
        Claude&apos;s view, not something the page states.
      </p>
    </div>
  );
}
