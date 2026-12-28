"use client";

import { useState, useTransition } from "react";
import { deleteGoalEntryAction, logGoalAction, syncGoalAction } from "@/app/actions/launches";
import { CATALOG } from "@/lib/integrations/catalog";
import type { GoalSource } from "@/lib/types";

/** What each tool counts. */
const COUNTS: Record<GoalSource, string> = { stripe: "new customers", google_analytics: "visitors", plausible: "visitors", calendly: "booked meetings" };

type Point = { date: string; total: number };

/** Progress toward the launch goal: a running total against the target. */
export function GoalTracker({
  launchId,
  goal,
  target,
  total,
  series,
  entries,
  today,
  sources,
}: {
  launchId: string;
  goal: string;
  target: number | null;
  total: number;
  series: Point[];
  entries: Array<{ id: string; date: string; value: number; source: "manual" | GoalSource }>;
  today: string;
  /** Connected tools that can count toward the goal. */
  sources: GoalSource[];
}) {
  const [date, setDate] = useState(today);
  const [value, setValue] = useState("");
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, start] = useTransition();
  const pct = target ? Math.min(100, Math.round((total / target) * 100)) : null;

  return (
    <section aria-labelledby="goal-heading">
      <h2 id="goal-heading" className="text-[20px] font-semibold tracking-tight">
        Goal
      </h2>
      <p className="mt-1 text-[15px] text-slate">{goal}</p>
      <p className="mt-4 text-[40px] leading-none font-semibold tracking-tight">
        <span className="num">{total.toLocaleString("en-US")}</span>
        {target ? <span className="num text-[20px] font-medium text-slate"> of {target.toLocaleString("en-US")}</span> : null}
      </p>
      {pct !== null ? (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-rule" aria-label={`${pct} percent of the goal`}>
          <div className="h-full bg-go" style={{ width: `${pct}%` }} />
        </div>
      ) : null}

      <Chart series={series} target={target} />

      <form
        className="mt-5 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const res = await logGoalAction(launchId, date, Number(value.replace(/[,\s]/g, "")));
            if (res.error) setNote({ text: res.error, error: true });
            else {
              setValue("");
              setNote(null);
            }
          });
        }}
      >
        <label className="text-[13px] text-slate">
          Date
          <input type="date" className="field num mt-1" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="text-[13px] text-slate">
          New since last entry
          <input inputMode="numeric" className="field num mt-1 w-36" value={value} onChange={(e) => setValue(e.target.value)} placeholder="42" required />
        </label>
        <button type="submit" className="btn btn-ink" disabled={busy}>
          Log progress
        </button>
      </form>

      {sources.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {sources.map((id) => (
            <button key={id} type="button" className="btn btn-quiet" disabled={busy} onClick={() => start(async () => setNote(toNote(await syncGoalAction(launchId, id))))}>
              {`Sync ${COUNTS[id]} from ${CATALOG[id].name}`}
            </button>
          ))}
        </div>
      ) : null}
      {note ? <p className={`mt-3 text-[14px] ${note.error ? "text-stop" : "text-go"}`}>{note.text}</p> : null}

      {entries.length ? (
        <ul className="mt-5 space-y-1">
          {entries
            .slice()
            .reverse()
            .slice(0, 12)
            .map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 text-[14px]">
                <span className="num text-slate">
                  {e.date} {e.source === "manual" ? "logged" : `from ${CATALOG[e.source].name}`}
                </span>
                <span className="num">
                  {e.source === "manual" ? "+" : "="}
                  {e.value.toLocaleString("en-US")}
                  <button type="button" className="ml-3 text-[12px] text-slate hover:text-stop" onClick={() => start(async () => deleteGoalEntryAction(launchId, e.id))}>
                    Remove
                  </button>
                </span>
              </li>
            ))}
        </ul>
      ) : null}
    </section>
  );
}

function toNote(res: { error?: string; message?: string }) {
  return res.error ? { text: res.error, error: true } : res.message ? { text: res.message } : null;
}

/** A running total line with the target as a dashed rule. */
function Chart({ series, target }: { series: Point[]; target: number | null }) {
  if (series.length === 0) return <p className="mt-4 text-[14px] text-slate">Log progress or sync a tool to see the chart.</p>;
  const w = 560;
  const h = 160;
  const pad = 24;
  const max = Math.max(target ?? 0, ...series.map((p) => p.total), 1);
  const x = (i: number) => (series.length === 1 ? w / 2 : pad + (i * (w - pad * 2)) / (series.length - 1));
  const y = (v: number) => h - pad - (v / max) * (h - pad * 2);
  const path = series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-5 w-full" role="img" aria-label="Progress over time">
      {target ? (
        <>
          <line x1={pad} x2={w - pad} y1={y(target)} y2={y(target)} stroke="var(--color-slate)" strokeDasharray="4 4" strokeWidth="1" />
          <text x={w - pad} y={y(target) - 6} textAnchor="end" fontSize="11" fill="var(--color-slate)">
            Goal
          </text>
        </>
      ) : null}
      <line x1={pad} x2={w - pad} y1={h - pad} y2={h - pad} stroke="var(--color-rule)" />
      <path d={path} fill="none" stroke="var(--color-go)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {series.map((p, i) => (
        <g key={p.date}>
          <circle cx={x(i)} cy={y(p.total)} r="3.5" fill="var(--color-go)" />
          {i === 0 || i === series.length - 1 ? (
            <text x={x(i)} y={h - 6} textAnchor={i === 0 ? "start" : "end"} fontSize="11" fill="var(--color-slate)">
              {p.date.slice(5)}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}
