import type { Task } from "@/lib/db/schema";
import { CATALOG } from "@/lib/integrations/catalog";
import { addDays, daysBetween } from "@/lib/time";
import { toolColor } from "./tool-chip";

const MAX_DAYS = 56;
const MAX_MARKS = 6;

/**
 * The launch at a glance: one column per day from today to a few days after launch,
 * with a mark for every task colored by the kind of tool.
 */
export function Timeline({ tasks, today, launchDate }: { tasks: Task[]; today: string; launchDate: string }) {
  const firstTask = tasks.reduce((min, t) => (t.dueDate < min ? t.dueDate : min), today);
  const lastTask = tasks.reduce((max, t) => (t.dueDate > max ? t.dueDate : max), addDays(launchDate, 3));
  const start = firstTask < today ? firstTask : today;
  const span = Math.min(MAX_DAYS, daysBetween(start, lastTask) + 1);
  const days = Array.from({ length: Math.max(1, span) }, (_, i) => addDays(start, i));

  const byDay = new Map<string, Task[]>();
  for (const t of tasks) byDay.set(t.dueDate, [...(byDay.get(t.dueDate) ?? []), t]);

  return (
    <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <ol className="flex min-w-max gap-[3px] pb-2" aria-label="Launch timeline">
        {days.map((day) => {
          const items = byDay.get(day) ?? [];
          const isLaunch = day === launchDate;
          const isToday = day === today;
          const [y, m, d] = day.split("-").map(Number) as [number, number, number];
          const weekday = new Intl.DateTimeFormat("en-US", { weekday: "narrow", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
          const past = day < today;
          return (
            <li
              key={day}
              title={`${day}: ${items.length} ${items.length === 1 ? "task" : "tasks"}`}
              className={`flex w-9 flex-col items-center rounded-md pt-2 pb-2.5 ${
                isLaunch ? "bg-ink text-white" : isToday ? "bg-white ring-1 ring-ink" : "bg-white/55"
              } ${past ? "opacity-45" : ""}`}
            >
              <span className={`text-[11px] ${isLaunch ? "text-white/70" : "text-slate"}`}>{weekday}</span>
              <span className="num text-[14px] font-semibold">{d}</span>
              <span className="mt-2 flex h-[54px] flex-col-reverse items-center gap-[3px]">
                {items.slice(0, MAX_MARKS).map((t) => (
                  <span
                    key={t.id}
                    className="block size-[7px] rounded-[2px]"
                    style={{
                      background: t.status === "skipped" ? "transparent" : toolColor(t.channel),
                      outline: isLaunch ? "1px solid rgb(255 255 255 / 0.5)" : undefined,
                      border: t.status === "skipped" ? `1px solid ${toolColor(t.channel)}` : undefined,
                    }}
                    aria-label={`${CATALOG[t.channel].name}: ${t.title}`}
                  />
                ))}
                {items.length > MAX_MARKS ? <span className="num text-[10px] leading-none">+{items.length - MAX_MARKS}</span> : null}
              </span>
              <span className={`mt-1 h-3 text-[10px] leading-3 font-semibold ${isLaunch ? "text-dawn" : "text-ink"}`}>
                {isLaunch ? "Go" : isToday ? "Now" : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
