import { and, desc, eq, gte, inArray } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { describe } from "@/lib/agent/dispatch";
import { RUN_INTERVAL_MINUTES } from "@/lib/agent/runner";
import { requireWorkspace } from "@/lib/auth/session";
import { splitWhy } from "@/lib/brief";
import { handoffText } from "@/lib/checks";
import { hasClaude } from "@/lib/config";
import { TEXT_ONLY } from "@/lib/design/need";
import { actions, launches, runs, tasks, type Action } from "@/lib/db/schema";
import { publisherFor } from "@/lib/integrations/publishers";
import { CATALOG, PUBLISHER_CHANNELS, publisherWouldAutomate, SIGNED_IN_POSTING, sortByCategory } from "@/lib/integrations/catalog";
import { FEEDS } from "@/lib/integrations/focus";
import { focusStatus } from "@/lib/integrations/readiness";
import { LAUNCH_BONUS, WELCOME_BONUS } from "@/lib/referrals";
import { isConnected, listConnections } from "@/lib/store";
import { formatHour, formatWhen, localDate, timeAgo } from "@/lib/time";
import type { IntegrationId } from "@/lib/types";
import { CopyButton, CreativeButtons, QueueList, RunButton, SendNowButton, UnscheduleButton, type QueueGroup } from "@/components/queue";
import { FocusNote } from "@/components/focus-note";
import { ToolChip } from "@/components/tool-chip";

export const dynamic = "force-dynamic";

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ launch?: string; tool?: string }> }) {
  const filters = await searchParams;
  const { db, workspace } = await requireWorkspace();
  const tz = workspace.timezone;
  const now = new Date();
  const since = new Date(now.getTime() - 3 * 86_400_000);

  const [[lastRun], open, ready, launchList, connections] = await Promise.all([
    db.select().from(runs).where(eq(runs.workspaceId, workspace.id)).orderBy(desc(runs.startedAt)).limit(1),
    db
      .select({ action: actions, launchName: launches.name, taskTitle: tasks.title, taskBrief: tasks.brief })
      .from(actions)
      .innerJoin(launches, eq(actions.launchId, launches.id))
      .innerJoin(tasks, eq(actions.taskId, tasks.id))
      .where(and(eq(actions.workspaceId, workspace.id), inArray(actions.status, ["pending", "approved", "failed"])))
      .orderBy(actions.scheduledFor),
    db
      .select({ action: actions, launchName: launches.name })
      .from(actions)
      .innerJoin(launches, eq(actions.launchId, launches.id))
      .where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "executed"), gte(actions.executedAt, since)))
      .orderBy(desc(actions.executedAt))
      .limit(30),
    db.select({ id: launches.id, name: launches.name }).from(launches).where(eq(launches.workspaceId, workspace.id)),
    listConnections(db, workspace.id),
  ]);

  // A workspace that has never had a launch starts with the setup, so new sign ups land on it.
  if (launchList.length === 0) redirect("/app/launches/new");

  const matches = (a: Action) => (!filters.launch || a.launchId === filters.launch) && (!filters.tool || a.integrationId === filters.tool);
  const pending = open.filter((r) => r.action.status === "pending" && matches(r.action));
  const scheduled = open.filter((r) => r.action.status === "approved" && matches(r.action));
  const failed = open.filter((r) => r.action.status === "failed" && matches(r.action));
  const handoffs = ready.filter((r) => r.action.result?.handoffUrl && matches(r.action));
  const toolsInQueue = sortByCategory([...new Set(open.map((r) => r.action.integrationId))]) as IntegrationId[];

  const groups = new Map<string, QueueGroup>();
  for (const row of pending) {
    const a = row.action;
    const g = groups.get(a.launchId) ?? { launchId: a.launchId, launchName: row.launchName, items: [] };
    g.items.push({
      id: a.id,
      integrationId: a.integrationId,
      payload: a.payload,
      when: formatWhen(a.scheduledFor, tz, now),
      date: localDate(a.scheduledFor, tz),
      time: new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(a.scheduledFor),
      taskTitle: row.taskTitle,
      why: splitWhy(row.taskBrief).why,
      limit: CATALOG[a.integrationId].limit,
      listingLimits: CATALOG[a.integrationId].listingLimits,
      assets: a.assets,
    });
    groups.set(a.launchId, g);
  }

  const canCanva = isConnected(connections.get("canva"));
  const publisher = publisherFor(workspace, connections) !== null;
  const textOnly = TEXT_ONLY.filter((id) => isConnected(connections.get(id)));
  const sendsPicture = FEEDS.filter((id) => !textOnly.includes(id) && (isConnected(connections.get(id)) || (publisher && PUBLISHER_CHANNELS.includes(id))));
  const focus = focusStatus(workspace, connections);
  const stale = lastRun && now.getTime() - lastRun.startedAt.getTime() > 3 * RUN_INTERVAL_MINUTES * 60_000;

  return (
    <div className="max-w-[920px]">
      <section aria-labelledby="agent-heading" className="relative overflow-hidden rounded-[14px] bg-night px-6 py-8 text-white md:px-10 md:py-10">
        <Horizon />
        <div className="relative md:pr-56">
          <h1 id="agent-heading" className="text-[15px] font-medium text-dawn">
            {workspace.paused
              ? "The agent is paused."
              : lastRun
                ? `Agent is on. Last run ${timeAgo(lastRun.startedAt, now)}.`
                : "The agent has not run yet."}
          </h1>
          <p className="mt-3 max-w-[30ch] text-[28px] leading-[1.15] font-semibold tracking-tight md:text-[36px]">
            {lastRun?.summary ?? "Claude drafts everything coming up, sends what you approve, and keeps going with your laptop closed."}
          </p>
          <p className="mt-4 max-w-[58ch] text-[15px] leading-relaxed text-white/70">
            {stale
              ? "The scheduler has not run in a while. Check that the hourly job is set up, or run it now."
              : `It runs in the cloud every few minutes and drafts ${workspace.lookaheadHours} hours ahead.${
                  workspace.quietStart != null && workspace.quietEnd != null
                    ? ` Nothing goes out between ${formatHour(workspace.quietStart)} and ${formatHour(workspace.quietEnd)}.`
                    : ""
                }`}
          </p>
          <div className="mt-7 flex flex-wrap items-start gap-5">
            <RunButton />
            <Link href="/app/agent" className="mt-2 text-[14px] font-medium text-white underline underline-offset-4">
              Run history
            </Link>
          </div>
        </div>
      </section>

      <aside aria-label="Invite offer" className="mt-4 flex flex-col gap-3 rounded-[14px] border border-dawn/60 bg-dawn/10 px-6 py-4 sm:flex-row sm:items-center sm:justify-between md:px-10">
        <p className="text-[15px] leading-snug">
          <span className="font-semibold">Invite a founder, get a free month when they pay.</span> They start with {WELCOME_BONUS} extra Claude actions, and
          you get {LAUNCH_BONUS} when they launch.
        </p>
        <Link href="/app/invite" className="btn btn-ink shrink-0">
          Get my link
        </Link>
      </aside>

      <section aria-labelledby="queue-heading" className="mt-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="queue-heading" className="text-[22px] font-semibold tracking-tight">
              Approve or deny
            </h2>
            <p className="mt-1 max-w-[60ch] text-[14px] text-slate">Nothing goes out until you approve it. Deny and it never goes out.</p>
          </div>
          {launchList.length > 0 ? (
            <form className="flex flex-wrap gap-2" action="/app">
              <label className="sr-only" htmlFor="f-launch">
                Launch
              </label>
              <select id="f-launch" name="launch" defaultValue={filters.launch ?? ""} className="field w-auto py-1.5 text-[14px]">
                <option value="">All launches</option>
                {launchList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <label className="sr-only" htmlFor="f-tool">
                Tool
              </label>
              <select id="f-tool" name="tool" defaultValue={filters.tool ?? ""} className="field w-auto py-1.5 text-[14px]">
                <option value="">All tools</option>
                {toolsInQueue.map((t) => (
                  <option key={t} value={t}>
                    {CATALOG[t].name}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn btn-quiet">
                Filter
              </button>
            </form>
          ) : null}
        </div>

        <FocusNote status={focus} />

        {groups.size === 0 ? (
          <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-slate">
            {launchList.length ? (
              filters.launch || filters.tool ? (
                "Nothing waiting for this filter."
              ) : (
                "Nothing to review. Claude drafts the next batch on its next run."
              )
            ) : (
              <>
                Nothing to review yet.{" "}
                <Link href="/app/launches/new" className="font-medium text-ink underline underline-offset-4">
                  Set up your first launch
                </Link>{" "}
                or{" "}
                <Link href="/app/claude" className="font-medium text-ink underline underline-offset-4">
                  tell Claude about it
                </Link>
                .
              </>
            )}
          </p>
        ) : (
          <QueueList
            groups={[...groups.values()]}
            bannedWords={workspace.bannedWords}
            canClaude={hasClaude()}
            canCanva={canCanva}
            publisher={publisher}
            signedIn={SIGNED_IN_POSTING.filter((id) => isConnected(connections.get(id)))}
            sendsPicture={sendsPicture}
            textOnly={textOnly}
            capcut
          />
        )}
      </section>

      {failed.length > 0 ? (
        <Section title="Hit a problem">
          {failed.map(({ action, launchName }) => (
            <Row key={action.id} action={action} launchName={launchName} detail={action.error ?? "Unknown error"} danger>
              <UnscheduleButton actionId={action.id} />
              <SendNowButton actionId={action.id} label="Try again" />
            </Row>
          ))}
        </Section>
      ) : null}

      {handoffs.length > 0 ? (
        <Section title="Ready to publish">
          {handoffs.map(({ action, launchName }) => (
            <Row key={action.id} action={action} launchName={launchName} detail={action.result?.note ?? ""} below={<CreativeButtons actionId={action.id} payload={action.payload} assets={action.assets} canCanva={canCanva} capcut integrationId={action.integrationId} />}>
              {publisherWouldAutomate(action.integrationId, publisher) && !isConnected(connections.get(action.integrationId)) ? (
                <Link href="/app/tools" className="btn btn-quiet">
                  Post automatically next time
                </Link>
              ) : null}
              <CopyButton text={handoffText(action.payload)} />
              {action.result?.handoffUrl ? (
                <a href={action.result.handoffUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ink">
                  Open {CATALOG[action.integrationId].name}
                </a>
              ) : null}
            </Row>
          ))}
        </Section>
      ) : null}

      {scheduled.length > 0 ? (
        <Section title="Approved and scheduled">
          {scheduled.map(({ action, launchName }) => (
            <Row key={action.id} action={action} launchName={launchName} detail={`Goes out ${lower(formatWhen(action.scheduledFor, tz, now))}`}>
              <UnscheduleButton actionId={action.id} />
              <SendNowButton actionId={action.id} />
            </Row>
          ))}
        </Section>
      ) : null}
    </div>
  );
}

function lower(s: string): string {
  return s.replace(/^([A-Z])/, (c) => c.toLowerCase());
}

/** A sun on the horizon, the one decorative mark in the app. Hidden on small screens. */
function Horizon() {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute right-6 bottom-0 hidden h-[78%] md:block" viewBox="0 0 280 170" preserveAspectRatio="xMaxYMax meet">
      <g fill="none" stroke="var(--color-dawn)" strokeWidth="1.5">
        <path d="M44 170a96 96 0 0 1 192 0" opacity="0.14" />
        <path d="M74 170a66 66 0 0 1 132 0" opacity="0.28" />
        <path d="M100 170a40 40 0 0 1 80 0" opacity="0.5" />
      </g>
      <path d="M118 170a22 22 0 0 1 44 0Z" fill="var(--color-dawn)" />
    </svg>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="text-[18px] font-semibold tracking-tight">{title}</h2>
      <ul className="mt-3">{children}</ul>
    </section>
  );
}

function Row({
  action,
  launchName,
  detail,
  danger,
  below,
  children,
}: {
  action: Action;
  launchName: string;
  detail: string;
  danger?: boolean;
  below?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="border-t border-rule py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ToolChip id={action.integrationId} />
            <span className="text-[13px] text-slate">{launchName}</span>
          </div>
          <p className="mt-1 truncate text-[15px]">{describe(action.payload)}</p>
          {detail ? <p className={`mt-0.5 text-[13px] ${danger ? "text-stop" : "text-slate"}`}>{detail}</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">{children}</div>
      </div>
      {below}
    </li>
  );
}
