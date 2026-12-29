import { BOARD_TOOLS } from "@/lib/integrations/boards";
import { CATALOG } from "@/lib/integrations/catalog";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth/session";
import { appUrl } from "@/lib/config";
import { actions, activity, launches, tasks, users, type Action, type LaunchScore, type Task } from "@/lib/db/schema";
import { GROWTH_DAYS, LAUNCH_TYPE_INFO } from "@/lib/launch-types";
import { inviteLink, LAUNCH_BONUS, referralCodeFor, SHARE_BONUS, WELCOME_BONUS } from "@/lib/referrals";
import { sharedPlanUrl } from "@/lib/share";
import { isConnected, listConnections } from "@/lib/store";
import { addDays, formatDay, formatWhen, localDate, relativeDays, zonedToInstant } from "@/lib/time";
import { planState } from "@/lib/agent/launches";
import { listLaunchScores, scoreBlocked } from "@/lib/agent/launch-score";
import { summarizeTasks } from "@/lib/agent/planner";
import { Checklist } from "@/components/checklist";
import { InviteShare } from "@/components/invite-share";
import { LaunchControls } from "@/components/launch-controls";
import { ScoreHead } from "@/components/launch-score-report";
import { AddTaskForm, TaskRow } from "@/components/plan";
import { PlanShare } from "@/components/plan-share";
import { PlanFailed } from "@/components/plan-failed";
import { ProductBriefPanel } from "@/components/product-brief";
import { CopyButton, RunButton } from "@/components/queue";
import { RefreshEvery } from "@/components/refresh-every";
import { Timeline } from "@/components/timeline";

export const metadata: Metadata = { title: "Launch" };
export const dynamic = "force-dynamic";

export default async function LaunchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) notFound();

  const tz = workspace.timezone;
  const now = new Date();
  const today = localDate(now, tz);

  const [plan, launchActions, log, connections, scores] = await Promise.all([
    db.select().from(tasks).where(eq(tasks.launchId, launch.id)).orderBy(asc(tasks.dueDate), asc(tasks.dueTime)),
    db.select().from(actions).where(eq(actions.launchId, launch.id)),
    db
      .select({ entry: activity, who: users.name })
      .from(activity)
      .leftJoin(users, eq(activity.userId, users.id))
      .where(eq(activity.launchId, launch.id))
      .orderBy(desc(activity.createdAt))
      .limit(40),
    listConnections(db, workspace.id),
    listLaunchScores(db, launch.id, 2),
  ]);

  const problem = log.find(({ entry }) => entry.level === "error")?.entry.message;
  const state = planState(launch, plan.length, Boolean(problem), now);
  // The rest of the page waits, so nothing is ticked or moved under the plan while it is written.
  if (state === "building") {
    return (
      <div className="max-w-[760px]">
        <RefreshEvery seconds={3} />
        <p className="text-[14px] text-slate">{LAUNCH_TYPE_INFO[launch.type].label}</p>
        <h1 className="text-[34px] leading-tight font-semibold tracking-tight">{launch.name}</h1>
        <div role="status" className="mt-6 rounded-[10px] border border-rule bg-white px-5 py-5">
          <p className="text-[18px] font-semibold">Claude is writing your plan</p>
          <p className="mt-1 text-[15px] leading-relaxed text-slate">
            It takes a minute or two and shows up here on its own. You can leave this page, Claude keeps going.
          </p>
        </div>
        <section aria-labelledby="invite-heading" className="mt-8">
          <h2 id="invite-heading" className="text-[20px] font-semibold tracking-tight">
            While you wait: give {WELCOME_BONUS}, get {LAUNCH_BONUS}
          </h2>
          <p className="mt-1 mb-4 max-w-[60ch] text-[15px] leading-relaxed text-slate">
            Know another founder? They get {WELCOME_BONUS} extra Claude actions with your link. You get {LAUNCH_BONUS} when they create a launch, and a
            free month when they pay.
          </p>
          <InviteShare
            link={inviteLink(await referralCodeFor(db, workspace))}
            welcomeBonus={WELCOME_BONUS}
            shareBonus={SHARE_BONUS}
            sharedOnX={Boolean(workspace.sharedOnXAt)}
          />
        </section>
      </div>
    );
  }

  const deciders = [...new Set(launchActions.map((a) => a.decidedBy).filter((x): x is string => Boolean(x)))];
  const names = new Map(
    deciders.length ? (await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, deciders))).map((u) => [u.id, u.name]) : [],
  );

  const byTask = new Map<string, Action[]>();
  for (const a of launchActions) byTask.set(a.taskId, [...(byTask.get(a.taskId) ?? []), a]);
  const days = new Map<string, Task[]>();
  for (const t of plan) days.set(t.dueDate, [...(days.get(t.dueDate) ?? []), t]);

  const waiting = launchActions.filter((a) => a.status === "pending").length;
  const horizon = new Date(now.getTime() + workspace.lookaheadHours * 3_600_000);
  const dueSoon = plan.filter((t) => t.status === "planned" && zonedToInstant(t.dueDate, t.dueTime, tz) <= horizon).length;
  const feedUrl = launch.feedToken ? `${appUrl()}/api/feed/${launch.feedToken}.ics` : null;
  const phases = launch.planSummary?.length ? launch.planSummary : summarizeTasks(plan.filter((t) => t.status !== "skipped"), launch.type);

  return (
    <div className="max-w-[1100px]">
      <Link href="/app/launches" className="text-[14px] text-slate hover:text-ink">
        Launches
      </Link>

      <header className="mt-3 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <p className="text-[14px] text-slate">{LAUNCH_TYPE_INFO[launch.type].label}</p>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">{launch.name}</h1>
          <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">{launch.product}</p>
          <p className="num mt-3 text-[15px]">
            {launch.type === "growth" ? (
              <>
                <span className="font-semibold">
                  Four weeks from {formatDay(launch.launchDate)} to {formatDay(addDays(launch.launchDate, GROWTH_DAYS - 1))}
                </span>{" "}
                <span className="text-slate">Claude plans the next four weeks on {formatDay(addDays(launch.launchDate, GROWTH_DAYS))}</span>
              </>
            ) : (
              <>
                <span className="font-semibold">Launches {formatDay(launch.launchDate)}</span>{" "}
                <span className="text-slate">{relativeDays(today, launch.launchDate)}</span>
              </>
            )}
            {launch.status === "paused" ? <span className="ml-3 font-semibold text-stop">Paused</span> : null}
            {launch.status === "done" ? <span className="ml-3 font-semibold text-slate">Archived</span> : null}
          </p>
          <p className="mt-1 text-[14px] text-slate">Goal: {launch.goal}</p>
        </div>
        <LaunchControls launchId={launch.id} status={launch.status} launchDate={launch.launchDate} name={launch.name} minDate={today} />
      </header>

      {state === "failed" ? <PlanFailed launchId={launch.id} reason={problem ?? "Claude was cut off before it finished the plan."} /> : null}

      <SuccessRate launchId={launch.id} scores={scores} blocked={scoreBlocked(launch, plan.length, today)} />

      <PlanShare launchId={launch.id} url={launch.shareToken ? sharedPlanUrl(launch.shareToken) : null} />

      <ProductBriefPanel launchId={launch.id} link={launch.link} brief={launch.productBrief ?? null} />

      {phases.length > 0 ? (
        <section aria-labelledby="summary-heading" className="mt-8">
          <h2 id="summary-heading" className="text-[20px] font-semibold tracking-tight">
            What happens when
          </h2>
          <ol className="mt-3 grid gap-3 md:grid-cols-2">
            {phases.map((p, i) => {
              const from = addDays(launch.launchDate, p.fromOffset);
              const to = addDays(launch.launchDate, p.toOffset);
              return (
                <li key={i} className="rounded-[10px] border border-rule bg-white px-5 py-4">
                  <p className="num text-[13px] font-semibold text-slate">{from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`}</p>
                  <p className="mt-0.5 text-[16px] font-semibold">{p.title}</p>
                  <p className="mt-1 text-[14px] leading-relaxed">{p.summary}</p>
                </li>
              );
            })}
          </ol>
          <p className="mt-2 text-[13px] text-slate">Every step is below, day by day. Change the time of any step, or have Claude do it now.</p>
        </section>
      ) : null}

      <div className="mt-10">
        <Checklist launchId={launch.id} items={launch.checklist} linear={isConnected(connections.get("linear"))} notion={isConnected(connections.get("notion"))}
          boards={BOARD_TOOLS.filter((id) => isConnected(connections.get(id))).map((id) => ({ id, name: CATALOG[id].name }))}
        />
      </div>

      <section className="mt-8" aria-label="Timeline">
        <Timeline tasks={plan} today={today} launchDate={launch.launchDate} />
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate">
          <span>
            {plan.filter((t) => t.status !== "skipped").length} tasks
            {launch.plannedBy === "claude" ? " planned by Claude" : launch.plannedBy === "template" ? " from the starter playbook" : ""}.
          </span>
          {waiting > 0 ? (
            <Link href={`/app?launch=${launch.id}`} className="font-medium text-ink underline underline-offset-4">
              {waiting} waiting for your OK
            </Link>
          ) : null}
          <Link href={`/app/launches/${launch.id}/prep`} className={`font-medium underline underline-offset-4 ${launch.prepKit ? "text-ink" : "text-stop"}`}>
            {launch.prepKit ? "Prep kit" : "Write the prep kit"}
          </Link>
          <Link href={`/app/launches/${launch.id}/report`} className="font-medium text-ink underline underline-offset-4">
            Report and goal tracker
          </Link>
          <Link href={`/app/launches/${launch.id}/war-room`} className="font-medium text-ink underline underline-offset-4">
            War room
          </Link>
          <Link href={`/app/launches/${launch.id}/teardown`} className="font-medium text-ink underline underline-offset-4">
            Competitor teardown
          </Link>
          <a href={`/api/launches/${launch.id}/csv`} className="font-medium text-ink underline underline-offset-4">
            Export CSV
          </a>
        </p>
      </section>

      {dueSoon > 0 && launch.status === "active" ? (
        <div className="mt-6 flex flex-col gap-4 rounded-[10px] border border-rule bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-[56ch] text-[15px] leading-relaxed">
            {dueSoon} {dueSoon === 1 ? "task is" : "tasks are"} coming up in the next {workspace.lookaheadHours} hours. The agent drafts{" "}
            {dueSoon === 1 ? "it" : "them"} on its next run, or you can have Claude draft {dueSoon === 1 ? "it" : "them"} now.
          </p>
          <RunButton variant="quiet" label="Draft now" />
        </div>
      ) : null}

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="plan-heading">
          <h2 id="plan-heading" className="text-[20px] font-semibold tracking-tight">
            Every step, day by day
          </h2>
          {plan.length === 0 ? <p className="mt-3 text-[15px] text-slate">No tasks yet. Rebuild the plan or add a task.</p> : null}
          {[...days.entries()].map(([day, dayTasks]) => (
            <div key={day} className="mt-6">
              <h3 className="num flex items-baseline gap-3 border-b border-ink pb-2 text-[15px] font-semibold">
                {formatDay(day)}
                <span className="font-normal text-slate">
                  {day === launch.launchDate ? (launch.type === "growth" ? "Start" : "Launch day") : relativeDays(today, day)}
                </span>
              </h3>
              <ul>
                {dayTasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    launchId={launch.id}
                    task={{
                      id: t.id,
                      dueDate: t.dueDate,
                      dueTime: t.dueTime,
                      channel: t.channel,
                      kind: t.kind,
                      title: t.title,
                      brief: t.brief,
                      status: t.status,
                      custom: Boolean(t.createdBy),
                      statusLine: statusLine(t, byTask.get(t.id) ?? [], names),
                    }}
                  />
                ))}
              </ul>
            </div>
          ))}
          <AddTaskForm launchId={launch.id} channels={launch.channels} defaultDate={launch.launchDate >= today ? launch.launchDate : today} />
        </section>

        <aside className="space-y-12">
          {feedUrl ? (
            <section>
              <h2 className="text-[16px] font-semibold">Plan in your calendar</h2>
              <p className="mt-1 text-[14px] leading-relaxed text-slate">Subscribe to this link in Google Calendar, Outlook or Apple Calendar. Anyone with the link can see the plan.</p>
              <div className="mt-2">
                <CopyButton text={feedUrl} label="Copy calendar link" />
              </div>
            </section>
          ) : null}

          <section aria-labelledby="log-heading">
            <h2 id="log-heading" className="text-[16px] font-semibold">
              Activity
            </h2>
            <ol className="mt-3 space-y-3">
              {log.map(({ entry, who }) => (
                <li key={entry.id} className="text-[14px] leading-snug">
                  <span className={entry.level === "error" ? "text-stop" : entry.level === "warning" ? "text-[#8a5a12]" : "text-ink"}>{entry.message}</span>
                  <span className="num mt-0.5 block text-[12px] text-slate">
                    {formatWhen(entry.createdAt, tz, now)}
                    {who ? `, ${who}` : entry.userId ? "" : ", agent"}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** The score when there is one, or the way to get it. Gone once launch day has passed without a score. */
function SuccessRate({ launchId, scores, blocked }: { launchId: string; scores: LaunchScore[]; blocked: string | null }) {
  const [latest, previous] = scores;
  if (!latest && blocked) return null;
  const href = `/app/launches/${launchId}/success`;
  return (
    <section aria-labelledby="success-heading" className="mt-8 rounded-[10px] border border-rule bg-white px-5 py-5">
      <h2 id="success-heading" className="text-[20px] font-semibold tracking-tight">
        Success rate
      </h2>
      {latest ? (
        <>
          <div className="mt-3">
            <ScoreHead report={latest.report} before={previous?.report.score} size={104} />
          </div>
          <p className="mt-3 text-[13px] text-slate">Claude&apos;s opinion before you start, not a measured number.</p>
          <Link href={href} className="btn btn-quiet mt-3">
            See what to fix
          </Link>
        </>
      ) : (
        <>
          <p className="mt-1 max-w-[62ch] text-[15px] leading-relaxed text-slate">How likely is this launch to reach its goal? Claude scores it out of 100 and says what to fix before you start.</p>
          <Link href={href} className="btn btn-ink mt-3">
            Score this launch
          </Link>
        </>
      )}
    </section>
  );
}

function statusLine(task: Task, list: Action[], names: Map<string, string>): string {
  if (task.status === "skipped") return "Removed";
  if (task.status === "planned") return "Claude drafts it ahead of time";
  const count = (s: Action["status"]) => list.filter((a) => a.status === s).length;
  const parts = [
    count("pending") && `${count("pending")} waiting for you`,
    count("approved") && `${count("approved")} scheduled`,
    count("executed") && `${count("executed")} done`,
    count("failed") && `${count("failed")} failed`,
    count("rejected") && `${count("rejected")} skipped`,
  ].filter(Boolean);
  const deciders = [...new Set(list.map((a) => (a.decidedBy ? names.get(a.decidedBy) : a.decidedAt ? "your rules" : null)).filter(Boolean))];
  return `${parts.length ? `Drafted: ${parts.join(", ")}` : "Drafted"}${deciders.length ? `. Decided by ${deciders.join(", ")}` : ""}`;
}
