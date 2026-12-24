import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityDays, creditsText, FeatureTable, plural, Tile } from "@/components/admin";
import { adminOverview, feed, isOwner, type AdminCompany } from "@/lib/admin";
import { requireWorkspace } from "@/lib/auth/session";
import { historySince, onlineNow } from "@/lib/presence";
import { addDays, formatDayTime, localDate, timeAgo, zonedToInstant } from "@/lib/time";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

const DAYS = 7;
const NEWEST = 80;

export default async function AdminPage() {
  const { db, user, workspace } = await requireWorkspace();
  if (!isOwner(user.email)) notFound();
  const now = new Date();
  const tz = workspace.timezone;
  const since = zonedToInstant(addDays(localDate(now, tz), 1 - DAYS), "00:00", tz);
  const [o, online, history] = await Promise.all([adminOverview(db, now, tz), onlineNow(db, now), historySince(db, since)]);
  // The founder has Ignita open all day, which would bury what customers do.
  const activity = feed(
    history.filter((h) => h.userId !== user.id),
    NEWEST,
  );
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(now);

  return (
    <div className="max-w-[1100px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Admin</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        Who uses Ignita, what they do, and what it costs you. Only you can open this page.
      </p>

      <section aria-label={`${month} so far`} className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="People" value={o.people.toLocaleString("en-US")} note={`${o.newPeople} new in ${month}`} />
        <Tile label={`Claude actions in ${month}`} value={o.actions.toLocaleString("en-US")} note={`${o.today.actions.toLocaleString("en-US")} today`} />
        <Tile label={`API credits in ${month}`} value={creditsText(o.month)} note={`${creditsText(o.today)} today`} />
        <Tile
          label="Online now"
          value={online.length.toLocaleString("en-US")}
          note={
            <Link href="/app/online" className="underline underline-offset-2 hover:text-ink">
              See who and which page
            </Link>
          }
        />
      </section>
      <p className="num mt-3 text-[13px] leading-relaxed text-slate">
        {o.costsFrom
          ? `Credits are counted from ${formatDayTime(o.costsFrom, tz)}, at Anthropic's list prices.`
          : "Credits are counted from the next time someone uses Claude, at Anthropic's list prices."}{" "}
        {o.month.unpriced > 0 ? `${plural(o.month.unpriced, "action")} used a model with no known price, so that cost is missing. ` : ""}
        Your balance is in the{" "}
        <a href="https://platform.claude.com/spending/billing" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
          Claude Console
        </a>
        .
      </p>

      <section aria-labelledby="people-heading" className="mt-12">
        <h2 id="people-heading" className="text-[20px] font-semibold tracking-tight">
          People
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] table-fixed text-left text-[14px]">
            <thead>
              <tr className="border-b border-ink text-slate">
                <th className="py-2 pr-4 font-medium">Who</th>
                <th className="w-[104px] py-2 text-right font-medium">Claude actions</th>
                <th className="w-[96px] py-2 text-right font-medium">API credits</th>
                <th className="w-[100px] py-2 text-right font-medium">Launches</th>
                <th className="w-[160px] py-2 pl-8 font-medium">Last seen</th>
                <th className="w-[21%] py-2 font-medium">Company and plan</th>
              </tr>
            </thead>
            <tbody>
              {o.companies.map((c) => (
                <CompanyRow key={c.id} company={c} me={user.id} now={now} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="credits-heading" className="mt-12">
        <h2 id="credits-heading" className="text-[20px] font-semibold tracking-tight">
          What the credits went on
        </h2>
        <FeatureTable features={o.features} empty={`Nothing yet in ${month}.`} />
      </section>

      <section aria-labelledby="activity-heading" className="mt-12">
        <h2 id="activity-heading" className="text-[20px] font-semibold tracking-tight">
          Last {DAYS} days
        </h2>
        <p className="mt-1 text-[13px] text-slate">
          What everyone else did.{" "}
          <Link href={`/app/admin/${user.id}`} className="underline underline-offset-2 hover:text-ink">
            See your own
          </Link>
        </p>
        {activity.length === 0 ? (
          <p className="mt-3 text-[15px] text-slate">No activity yet.</p>
        ) : (
          <>
            <ActivityDays items={activity} tz={tz} now={now} />
            {activity.length === NEWEST ? (
              <p className="mt-4 text-[13px] text-slate">These are the newest {NEWEST}. Open a person to see everything they did in the last 30 days.</p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

function CompanyRow({ company: c, me, now }: { company: AdminCompany; me: string; now: Date }) {
  return (
    <tr className="border-b border-rule align-top">
      <td className="py-3 pr-4">
        <ul className="flex flex-col gap-2">
          {c.people.map((p) => (
            <li key={p.id}>
              <Link href={`/app/admin/${p.id}`} className="font-semibold hover:underline">
                {p.name}
              </Link>
              {p.id === me ? <span className="text-slate"> (you)</span> : null}
              <span className="block truncate text-[13px] text-slate" title={p.email}>
                {p.email}
              </span>
              {c.people.length > 1 ? (
                <span className="num block text-[13px] text-slate">
                  {plural(p.spend.actions, "action")}, {creditsText(p.spend)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </td>
      <td className="num py-3 text-right">
        <span className="font-semibold">{c.used.toLocaleString("en-US")}</span>
        <span className="block text-[13px] text-slate">{c.left.toLocaleString("en-US")} left</span>
      </td>
      <td className="num py-3 text-right font-semibold">{creditsText(c.spend)}</td>
      <td className="num py-3 text-right">{c.launches}</td>
      <td className="num py-3 pl-8 whitespace-nowrap">{c.lastSeenAt ? timeAgo(c.lastSeenAt, now) : "Never"}</td>
      <td className="py-3">
        {c.name}
        <span className="block text-[13px] text-slate">{c.plan}</span>
      </td>
    </tr>
  );
}
