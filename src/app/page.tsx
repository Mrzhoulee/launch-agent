import { and, desc, eq, gte, inArray } from "drizzle-orm";
import Link from "next/link";
import { describe } from "@/lib/agent/dispatch";
import { getDb } from "@/lib/db";
import { actions, launches, runs, tasks, type Action } from "@/lib/db/schema";
import { CATALOG } from "@/lib/integrations/catalog";
import { getWorkspace } from "@/lib/store";
import { formatWhen } from "@/lib/time";
import { ApproveAllButton, CopyButton, QueueItem, RunButton, SendNowButton, type QueueItemData } from "@/components/queue";
import { ToolChip } from "@/components/tool-chip";

export const dynamic = "force-dynamic";

export default async function MorningPage() {
  const db = await getDb();
  const workspace = await getWorkspace(db);
  const tz = workspace.timezone;
  const now = new Date();
  const since = new Date(now.getTime() - 3 * 86_400_000);

  const [lastRun] = await db
    .select()
    .from(runs)
    .where(eq(runs.workspaceId, workspace.id))
    .orderBy(desc(runs.startedAt))
    .limit(1);

  const open = await db
    .select({ action: actions, launchName: launches.name, taskTitle: tasks.title })
    .from(actions)
    .innerJoin(launches, eq(actions.launchId, launches.id))
    .innerJoin(tasks, eq(actions.taskId, tasks.id))
    .where(and(eq(actions.workspaceId, workspace.id), inArray(actions.status, ["pending", "approved", "failed"])))
    .orderBy(actions.scheduledFor);

  const ready = await db
    .select({ action: actions, launchName: launches.name })
    .from(actions)
    .innerJoin(launches, eq(actions.launchId, launches.id))
    .where(
      and(
        eq(actions.workspaceId, workspace.id),
        eq(actions.status, "executed"),
        inArray(actions.integrationId, ["x", "linkedin", "instagram", "tiktok"]),
        gte(actions.executedAt, since),
      ),
    )
    .orderBy(desc(actions.executedAt))
    .limit(12);

  const [anyLaunch] = await db.select({ id: launches.id }).from(launches).where(eq(launches.workspaceId, workspace.id)).limit(1);

  const pending = open.filter((r) => r.action.status === "pending");
  const scheduled = open.filter((r) => r.action.status === "approved" && r.action.scheduledFor > now);
  const failed = open.filter((r) => r.action.status === "failed");

  const groups = new Map<string, { name: string; items: QueueItemData[] }>();
  for (const row of pending) {
    const g = groups.get(row.action.launchId) ?? { name: row.launchName, items: [] };
    g.items.push({
      id: row.action.id,
      integrationId: row.action.integrationId,
      payload: row.action.payload,
      when: formatWhen(row.action.scheduledFor, tz, now),
      taskTitle: row.taskTitle,
      limit: CATALOG[row.action.integrationId].limit,
    });
    groups.set(row.action.launchId, g);
  }

  return (
    <div className="max-w-[880px]">
      <NightPanel
        summary={lastRun?.summary ?? null}
        ranAt={lastRun ? formatWhen(lastRun.startedAt, tz, now) : null}
        scheduled={lastRun?.trigger === "schedule"}
        waiting={pending.length}
        nightHour={workspace.nightHour}
      />

      <section aria-labelledby="queue-heading" className="mt-12">
        <h2 id="queue-heading" className="text-[22px] font-semibold tracking-tight">
          Needs your OK
        </h2>
        {groups.size === 0 ? (
          <p className="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-slate">
            {anyLaunch ? (
              "Nothing to review. The night shift will draft the next batch while you sleep."
            ) : (
              <>
                Nothing to review yet.{" "}
                <Link href="/launches/new" className="font-medium text-ink underline underline-offset-4">
                  Set up your first launch
                </Link>{" "}
                and the agent starts drafting tonight.
              </>
            )}
          </p>
        ) : (
          [...groups.entries()].map(([launchId, group]) => (
            <div key={launchId} className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
                <Link href={`/launches/${launchId}`} className="text-[16px] font-semibold hover:underline">
                  {group.name}
                </Link>
                {group.items.length > 1 ? <ApproveAllButton launchId={launchId} count={group.items.length} /> : null}
              </div>
              <ul>
                {group.items.map((item) => (
                  <QueueItem key={item.id} item={item} />
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      {failed.length > 0 ? (
        <Section title="Hit a problem">
          {failed.map(({ action, launchName }) => (
            <Row key={action.id} action={action} launchName={launchName} detail={action.error ?? "Unknown error"} danger>
              <SendNowButton actionId={action.id} label="Try again" />
            </Row>
          ))}
        </Section>
      ) : null}

      {ready.length > 0 ? (
        <Section title="Ready to publish">
          {ready.map(({ action, launchName }) => (
            <Row key={action.id} action={action} launchName={launchName} detail={action.result?.note ?? ""}>
              <CopyButton text={action.payload.kind === "clip" ? action.payload.caption : action.payload.kind === "post" ? action.payload.text : ""} />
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
            <Row
              key={action.id}
              action={action}
              launchName={launchName}
              detail={`Goes out ${formatWhen(action.scheduledFor, tz, now).replace(/^([A-Z])/, (c) => c.toLowerCase())}`}
            >
              <SendNowButton actionId={action.id} />
            </Row>
          ))}
        </Section>
      ) : null}
    </div>
  );
}

function NightPanel({
  summary,
  ranAt,
  scheduled,
  waiting,
  nightHour,
}: {
  summary: string | null;
  ranAt: string | null;
  scheduled: boolean;
  waiting: number;
  nightHour: number;
}) {
  const hour = new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, nightHour)));
  return (
    <section aria-labelledby="night-heading" className="relative overflow-hidden rounded-[14px] bg-night px-6 py-8 text-white md:px-10 md:py-10">
      <Horizon />
      <div className="relative md:pr-56">
        <h1 id="night-heading" className="text-[15px] font-medium text-dawn">
          {ranAt
            ? `${scheduled ? "While you slept. " : ""}Last run ${ranAt.replace(/^([A-Z])/, (c) => c.toLowerCase())}.`
            : "The night shift has not run yet."}
        </h1>
        <p className="mt-3 max-w-[30ch] text-[30px] leading-[1.15] font-semibold tracking-tight md:text-[38px]">
          {summary ?? `Every night at ${hour} the agent drafts everything due in the next two days.`}
        </p>
        <p className="mt-4 max-w-[56ch] text-[15px] leading-relaxed text-white/70">
          {waiting > 0
            ? `${waiting} ${waiting === 1 ? "item is" : "items are"} waiting below. Approve, edit or skip, and the agent sends each one at its time.`
            : `It runs again tonight at ${hour}. You can also run it now.`}
        </p>
        <div className="mt-7">
          <RunButton />
        </div>
      </div>
    </section>
  );
}

/** A sun on the horizon, the one decorative mark in the app. Hidden on small screens. */
function Horizon() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute right-6 bottom-0 hidden h-[78%] md:block"
      viewBox="0 0 280 170"
      preserveAspectRatio="xMaxYMax meet"
    >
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
  children,
}: {
  action: Action;
  launchName: string;
  detail: string;
  danger?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 border-t border-rule py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <ToolChip id={action.integrationId} />
          <span className="text-[13px] text-slate">{launchName}</span>
        </div>
        <p className="mt-1 truncate text-[15px]">{describe(action.payload)}</p>
        {detail ? <p className={`mt-0.5 text-[13px] ${danger ? "text-stop" : "text-slate"}`}>{detail}</p> : null}
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </li>
  );
}
