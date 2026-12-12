import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth/session";
import { payloadText } from "@/lib/checks";
import { launches } from "@/lib/db/schema";
import { featureUnlocked, launchedFriends, unlockMessage } from "@/lib/referrals";
import { formatDay } from "@/lib/time";
import { PLATFORM_NAME, readable, warRoom } from "@/lib/war-room";
import { ToolChip } from "@/components/tool-chip";
import { AutoRefresh, UnwatchButton, WatchForm } from "@/components/war-room";

export const metadata: Metadata = { title: "War room" };
export const dynamic = "force-dynamic";

function dayLabel(day: number): string {
  if (day === 0) return "Launch day";
  if (day < 0) return `${-day} day${day === -1 ? "" : "s"} to launch`;
  return `Day ${day + 1} of the launch`;
}

export default async function WarRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) notFound();
  const unlocked = featureUnlocked(workspace, "war_room", await launchedFriends(db, workspace.id));

  const header = (
    <>
      <Link href={`/app/launches/${launch.id}`} className="text-[14px] text-slate hover:text-ink">
        {launch.name}
      </Link>
      <h1 className="mt-3 text-[30px] font-semibold tracking-tight">War room</h1>
    </>
  );

  if (!unlocked) {
    return (
      <div className="max-w-[1000px]">
        {header}
        <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">
          One screen for launch day: what went out, what is next, and every comment that needs an answer, with replies drafted.
        </p>
        <p className="mt-8 rounded-[10px] border border-rule bg-white px-5 py-4 text-[15px] leading-relaxed">
          {unlockMessage("war_room")}{" "}
          <Link href="/app/invite" className="font-medium underline underline-offset-4">
            Invite founders
          </Link>{" "}
          or{" "}
          <Link href="/app/billing" className="font-medium underline underline-offset-4">
            pick a plan
          </Link>
          .
        </p>
      </div>
    );
  }

  const room = await warRoom(db, workspace, launch);
  const time = (d: Date) => new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: workspace.timezone }).format(d);
  const goal = room.report.goal.target
    ? `${room.report.goal.total.toLocaleString("en-US")} of ${room.report.goal.target.toLocaleString("en-US")}`
    : room.report.goal.total.toLocaleString("en-US");

  return (
    <div className="max-w-[1000px]">
      {header}
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[15px] text-slate">
          <span className="font-semibold text-ink">{dayLabel(room.day)}</span> · launch day {formatDay(launch.launchDate)}
        </p>
        <AutoRefresh launchId={launch.id} />
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-6 border-y border-rule py-6 sm:grid-cols-4">
        <Stat label="Sent today" value={room.sentToday.toLocaleString("en-US")} />
        <Stat label="Waiting for your OK" value={room.waiting.toLocaleString("en-US")} href={room.waiting ? `/app?launch=${launch.id}` : undefined} />
        <Stat label="Clicks" value={room.report.clicks.toLocaleString("en-US")} />
        <Stat label={launch.goal ? `Goal: ${launch.goal}` : "Goal"} value={goal} />
      </dl>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="talk-heading">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="talk-heading" className="text-[20px] font-semibold tracking-tight">
              Needs an answer
            </h2>
            <Link href="/app/inbox" className="text-[14px] font-medium underline underline-offset-4">
              Open inbox
            </Link>
          </div>
          {room.conversations.length === 0 ? (
            <p className="mt-3 text-[15px] leading-relaxed text-slate">
              Nothing waiting. Comments from watched Hacker News threads, Gmail, Bluesky and Telegram show up here with Claude&apos;s draft.
            </p>
          ) : (
            <ul className="mt-3 grid gap-2">
              {room.conversations.map((m) => (
                <li key={m.id} className="rounded-[10px] border border-rule bg-white px-4 py-3">
                  <p className="text-[13px] text-slate">
                    <span className="font-semibold text-ink">{m.fromName || m.fromAddress || "Someone"}</span> on{" "}
                    {m.meta.kind === "manual" ? m.meta.platform : m.source === "gmail" ? "Gmail" : m.source === "bluesky" ? "Bluesky" : "Telegram"} · {time(m.receivedAt)}
                  </p>
                  <p className="mt-1 line-clamp-3 text-[15px] leading-relaxed">{m.body}</p>
                  {m.reply ? (
                    <p className="mt-2 line-clamp-2 border-l-2 border-go/50 pl-3 text-[14px] leading-relaxed text-slate">Draft: {m.reply}</p>
                  ) : m.status === "new" ? (
                    <p className="mt-2 text-[13px] text-slate">Claude drafts a reply on the next check.</p>
                  ) : null}
                  <p className="mt-2 flex flex-wrap gap-3 text-[13px]">
                    <Link href="/app/inbox" className="font-medium underline underline-offset-4">
                      Reply in inbox
                    </Link>
                    {m.meta.kind === "manual" && m.meta.url ? (
                      <a href={m.meta.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">
                        Open on {m.meta.platform}
                      </a>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid content-start gap-10">
          <section aria-labelledby="next-heading">
            <h2 id="next-heading" className="text-[20px] font-semibold tracking-tight">
              Up next
            </h2>
            {room.upNext.length === 0 ? (
              <p className="mt-3 text-[15px] text-slate">Nothing scheduled.</p>
            ) : (
              <ul className="mt-3 grid gap-2">
                {room.upNext.map((a) => (
                  <li key={a.id} className="rounded-[10px] border border-rule bg-white px-4 py-3">
                    <p className="flex items-center justify-between gap-2 text-[13px] text-slate">
                      <ToolChip id={a.integrationId} />
                      <span>
                        {time(a.scheduledFor)}
                        {a.status === "pending" ? " · needs your OK" : ""}
                      </span>
                    </p>
                    <p className="mt-1 line-clamp-2 text-[14px] leading-relaxed">{payloadText(a.payload)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="watch-heading">
            <h2 id="watch-heading" className="text-[20px] font-semibold tracking-tight">
              Watching
            </h2>
            <ul className="mt-3 grid gap-2">
              {room.watches.map((w) => (
                <li key={w.id} className="rounded-[10px] border border-rule bg-white px-4 py-3 text-[14px]">
                  <div className="flex items-center justify-between gap-2">
                    <a href={w.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">
                      {PLATFORM_NAME[w.platform]}
                    </a>
                    <UnwatchButton launchId={launch.id} threadId={w.id} />
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate">
                    {readable(w.platform)
                      ? w.lastError
                        ? w.lastError
                        : "New comments go to your inbox with a drafted reply."
                      : `${PLATFORM_NAME[w.platform]} does not let Ignita read comments. Paste the ones that need an answer into the inbox and Claude drafts the reply.`}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <WatchForm launchId={launch.id} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <div>
      <dt className="text-[13px] text-slate">{label}</dt>
      <dd className="num mt-1 text-[24px] font-semibold tracking-tight">
        {href ? (
          <Link href={href} className="underline underline-offset-4">
            {value}
          </Link>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}
