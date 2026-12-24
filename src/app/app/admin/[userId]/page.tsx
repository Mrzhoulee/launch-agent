import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityDays, creditsText, FeatureTable, plural, Tile } from "@/components/admin";
import { adminPerson, feed, isOwner } from "@/lib/admin";
import { requireWorkspace } from "@/lib/auth/session";
import { historySince } from "@/lib/presence";
import { addDays, formatDay, formatDayTime, localDate, timeAgo, zonedToInstant } from "@/lib/time";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

const DAYS = 30;
const STATUS = { active: "running", paused: "paused", done: "done" } as const;

export default async function AdminPersonPage({ params }: { params: Promise<{ userId: string }> }) {
  const { db, user, workspace } = await requireWorkspace();
  if (!isOwner(user.email)) notFound();
  const now = new Date();
  const tz = workspace.timezone;
  const p = await adminPerson(db, (await params).userId, now);
  if (!p) notFound();
  const since = zonedToInstant(addDays(localDate(now, tz), 1 - DAYS), "00:00", tz);
  const activity = feed(await historySince(db, since, p.id), Number.POSITIVE_INFINITY);
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(now);
  const hasTeammates = p.companies.some((c) => c.people.length > 1);

  return (
    <div className="max-w-[1100px]">
      <Link href="/app/admin" className="text-[14px] text-slate underline underline-offset-2 hover:text-ink">
        Back to Admin
      </Link>
      <h1 className="mt-3 text-[30px] font-semibold tracking-tight">{p.name}</h1>
      <p className="mt-1 text-[15px] text-slate">{p.email}</p>

      <section aria-label="At a glance" className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={`Claude actions in ${month}`} value={p.used.month.toLocaleString("en-US")} note={`${p.used.ever.toLocaleString("en-US")} in total`} />
        <Tile label={`API credits in ${month}`} value={creditsText(p.month)} note={`${creditsText(p.ever)} in total`} />
        <Tile label="Last seen" value={timeAgo(p.lastSeenAt, now)} note={formatDayTime(p.lastSeenAt, tz)} />
        <Tile label="Signed up" value={formatDay(localDate(p.signedUpAt, tz), { weekday: false })} note={timeAgo(p.signedUpAt, now)} />
      </section>
      {p.costsFrom ? (
        <p className="num mt-3 max-w-[76ch] text-[13px] leading-relaxed text-slate">
          Credits{hasTeammates ? ", and actions per person in a team," : ""} are counted from {formatDayTime(p.costsFrom, tz)}.
        </p>
      ) : null}

      <section aria-labelledby="company-heading" className="mt-12">
        <h2 id="company-heading" className="text-[20px] font-semibold tracking-tight">
          {p.companies.length === 1 ? "Company" : "Companies"}
        </h2>
        {p.companies.length === 0 ? <p className="mt-3 text-[15px] text-slate">Not in any company.</p> : null}
        <ul className="mt-4 flex flex-col gap-3">
          {p.companies.map((c) => {
            const own = p.launches.filter((l) => l.workspaceId === c.id);
            return (
              <li key={c.id} className="rounded-[10px] border border-rule bg-white px-5 py-4 text-[14px]">
                <p className="text-[16px] font-semibold">
                  {c.name}
                  <span className="font-normal text-slate">, {c.plan} plan</span>
                </p>
                <p className="num mt-1">
                  {plural(c.used, "Claude action")} used in {month}, {c.left.toLocaleString("en-US")} left
                  {c.people.length > 1 ? `, ${c.people.length} people` : ""}
                </p>
                <p className="mt-1 text-slate">
                  {own.length === 0 ? "No launches yet" : `Launches: ${own.map((l) => `${l.name} (${STATUS[l.status]})`).join(", ")}`}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="used-heading" className="mt-12">
        <h2 id="used-heading" className="text-[20px] font-semibold tracking-tight">
          What Claude did for them in {month}
        </h2>
        <FeatureTable features={p.features} empty="Nothing counted yet." />
      </section>

      <section aria-labelledby="activity-heading" className="mt-12">
        <h2 id="activity-heading" className="text-[20px] font-semibold tracking-tight">
          Last {DAYS} days
        </h2>
        {activity.length === 0 ? (
          <p className="mt-3 text-[15px] text-slate">No activity in the last {DAYS} days.</p>
        ) : (
          <ActivityDays items={activity} tz={tz} now={now} names={false} />
        )}
      </section>
    </div>
  );
}
