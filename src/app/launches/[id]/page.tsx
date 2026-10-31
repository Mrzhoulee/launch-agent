import { and, asc, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { actions, activity, launches, tasks, type Action, type Task } from "@/lib/db/schema";
import { KIND_LABEL } from "@/lib/integrations/catalog";
import { getWorkspace } from "@/lib/store";
import { HORIZON_HOURS } from "@/lib/agent/night-shift";
import { formatDay, formatWhen, localDate, relativeDays, zonedToInstant } from "@/lib/time";
import { LaunchControls } from "@/components/launch-controls";
import { RunButton } from "@/components/queue";
import { Timeline } from "@/components/timeline";
import { ToolChip } from "@/components/tool-chip";

export const dynamic = "force-dynamic";

export default async function LaunchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const workspace = await getWorkspace(db);
  const [launch] = await db
    .select()
    .from(launches)
    .where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id)))
    .limit(1);
  if (!launch) notFound();

  const tz = workspace.timezone;
  const now = new Date();
  const today = localDate(now, tz);

  const [plan, launchActions, log] = await Promise.all([
    db.select().from(tasks).where(eq(tasks.launchId, launch.id)).orderBy(asc(tasks.dueDate), asc(tasks.dueTime)),
    db.select().from(actions).where(eq(actions.launchId, launch.id)),
    db.select().from(activity).where(eq(activity.launchId, launch.id)).orderBy(desc(activity.createdAt)).limit(30),
  ]);

  const actionsByTask = new Map<string, Action[]>();
  for (const a of launchActions) actionsByTask.set(a.taskId, [...(actionsByTask.get(a.taskId) ?? []), a]);

  const days = new Map<string, Task[]>();
  for (const t of plan) days.set(t.dueDate, [...(days.get(t.dueDate) ?? []), t]);

  const waiting = launchActions.filter((a) => a.status === "pending").length;
  const horizon = new Date(now.getTime() + HORIZON_HOURS * 3_600_000);
  const dueSoon = plan.filter((t) => t.status === "planned" && zonedToInstant(t.dueDate, t.dueTime, tz) <= horizon).length;

  return (
    <div className="max-w-[1080px]">
      <Link href="/launches" className="text-[14px] text-slate hover:text-ink">
        Launches
      </Link>

      <header className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">{launch.name}</h1>
          <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">{launch.product}</p>
          <p className="num mt-3 text-[15px]">
            <span className="font-semibold">Launches {formatDay(launch.launchDate)}</span>{" "}
            <span className="text-slate">{relativeDays(today, launch.launchDate)}</span>
            {launch.status === "paused" ? <span className="ml-3 font-semibold text-stop">Paused</span> : null}
          </p>
        </div>
        <LaunchControls launchId={launch.id} status={launch.status} />
      </header>

      <section className="mt-8" aria-label="Timeline">
        <Timeline tasks={plan} today={today} launchDate={launch.launchDate} />
        <p className="mt-2 text-[13px] text-slate">
          {plan.length} tasks{launch.plannedBy === "claude" ? " planned by Claude" : launch.plannedBy === "template" ? " from the starter playbook" : ""}.{" "}
          {waiting > 0 ? (
            <Link href="/" className="font-medium text-ink underline underline-offset-4">
              {waiting} waiting for your OK
            </Link>
          ) : (
            "Nothing waiting for you."
          )}
        </p>
      </section>

      {dueSoon > 0 && launch.status === "active" ? (
        <div className="mt-6 flex flex-col gap-4 rounded-[10px] border border-rule bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-[56ch] text-[15px] leading-relaxed">
            {dueSoon} {dueSoon === 1 ? "task is" : "tasks are"} due in the next two days. The night shift drafts{" "}
            {dueSoon === 1 ? "it" : "them"} tonight, or you can draft {dueSoon === 1 ? "it" : "them"} now and review in the
            morning queue.
          </p>
          <RunButton variant="quiet" label={dueSoon === 1 ? "Draft it now" : "Draft them now"} />
        </div>
      ) : null}

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-labelledby="plan-heading">
          <h2 id="plan-heading" className="text-[20px] font-semibold tracking-tight">
            The plan
          </h2>
          {plan.length === 0 ? (
            <p className="mt-3 text-[15px] text-slate">No tasks yet. Rebuild the plan or add more tools to this launch.</p>
          ) : (
            [...days.entries()].map(([day, dayTasks]) => (
              <div key={day} className="mt-6">
                <h3 className="num flex items-baseline gap-3 border-b border-ink pb-2 text-[15px] font-semibold">
                  {formatDay(day)}
                  <span className="font-normal text-slate">
                    {day === launch.launchDate ? "Launch day" : relativeDays(today, day)}
                  </span>
                </h3>
                <ul>
                  {dayTasks.map((t) => (
                    <TaskRow key={t.id} task={t} taskActions={actionsByTask.get(t.id) ?? []} />
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>

        <aside aria-labelledby="log-heading">
          <h2 id="log-heading" className="text-[20px] font-semibold tracking-tight">
            Activity
          </h2>
          <ol className="mt-4 space-y-3">
            {log.map((entry) => (
              <li key={entry.id} className="text-[14px] leading-snug">
                <span
                  className={
                    entry.level === "error" ? "text-stop" : entry.level === "warning" ? "text-[#8a5a12]" : "text-ink"
                  }
                >
                  {entry.message}
                </span>
                <span className="num mt-0.5 block text-[12px] text-slate">{formatWhen(entry.createdAt, tz, now)}</span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}

function TaskRow({ task, taskActions }: { task: Task; taskActions: Action[] }) {
  return (
    <li className="grid gap-x-6 gap-y-1 border-b border-rule py-4 sm:grid-cols-[56px_140px_minmax(0,1fr)]">
      <span className="num text-[14px] text-slate">{task.dueTime}</span>
      <span>
        <ToolChip id={task.channel} />
        <span className="block text-[12px] text-slate">{KIND_LABEL[task.kind]}</span>
      </span>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold">{task.title}</p>
        <p className="mt-0.5 text-[14px] leading-relaxed text-slate">{task.brief}</p>
        <p className="mt-1.5 text-[13px] font-medium">{taskStatus(task, taskActions)}</p>
      </div>
    </li>
  );
}

function taskStatus(task: Task, list: Action[]): string {
  if (task.status === "skipped") return "Skipped";
  if (task.status === "planned") return "Drafts the night before";
  const count = (s: Action["status"]) => list.filter((a) => a.status === s).length;
  const parts = [
    count("pending") && `${count("pending")} waiting for you`,
    count("approved") && `${count("approved")} scheduled`,
    count("executed") && `${count("executed")} done`,
    count("failed") && `${count("failed")} failed`,
    count("rejected") && `${count("rejected")} skipped`,
  ].filter(Boolean);
  return parts.length ? `Drafted: ${parts.join(", ")}` : "Drafted";
}
