import Link from "next/link";
import { byDay, type FeatureSpend, type FeedItem, type Spend } from "@/lib/admin";
import { usd } from "@/lib/billing/claude-cost";
import { entryText, entryTime } from "@/lib/presence";
import { formatDay, localDate, relativeDays } from "@/lib/time";

/** Pieces the admin pages share. */

export function creditsText(spend: Spend): string {
  return spend.actions > 0 && spend.unpriced === spend.actions ? "not known" : usd(spend.costMicros);
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

export function Tile({ label, value, note }: { label: string; value: string; note: React.ReactNode }) {
  return (
    <div className="rounded-[10px] border border-rule bg-white px-5 py-4">
      <p className="text-[13px] font-semibold text-slate">{label}</p>
      <p className="num mt-1 text-[26px] font-semibold tracking-tight">{value}</p>
      <p className="num mt-0.5 text-[13px] text-slate">{note}</p>
    </div>
  );
}

/** Each thing Claude was used for, with a bar for its share of the credits. */
export function FeatureTable({ features, empty }: { features: FeatureSpend[]; empty: string }) {
  if (features.length === 0) return <p className="mt-3 text-[15px] text-slate">{empty}</p>;
  const most = Math.max(...features.map((f) => f.costMicros), 1);
  return (
    <table className="mt-4 w-full max-w-[720px] text-left text-[14px]">
      <thead>
        <tr className="border-b border-ink text-slate">
          <th className="py-2 font-medium">What for</th>
          <th className="hidden w-[38%] py-2 sm:table-cell">
            <span className="sr-only">Share of the credits</span>
          </th>
          <th className="py-2 text-right font-medium">Actions</th>
          <th className="py-2 text-right font-medium">API credits</th>
        </tr>
      </thead>
      <tbody>
        {features.map((f) => (
          <tr key={f.feature} className="border-b border-rule">
            <td className="py-2.5 pr-4">{f.label}</td>
            <td className="hidden py-2.5 sm:table-cell" aria-hidden="true">
              <div className="h-1.5 rounded-r-full bg-cat-email" style={{ width: `${(f.costMicros / most) * 100}%` }} />
            </td>
            <td className="num py-2.5 text-right">{f.actions.toLocaleString("en-US")}</td>
            <td className="num py-2.5 pl-4 text-right font-semibold">{creditsText(f)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Who did what and when, a block for each day. Names are left out on a person's own page. */
export function ActivityDays({ items, tz, now, names = true }: { items: FeedItem[]; tz: string; now: Date; names?: boolean }) {
  const today = localDate(now, tz);
  return (
    <div className="mt-4 flex flex-col gap-6">
      {byDay(items, tz).map((day) => (
        <section key={day.date} aria-label={formatDay(day.date)}>
          <h3 className="text-[14px] font-semibold">
            {formatDay(day.date)}
            <span className="font-normal text-slate">, {relativeDays(today, day.date)}</span>
          </h3>
          <ul className="mt-2 divide-y divide-rule rounded-[10px] border border-rule bg-white">
            {day.items.map((item, i) => (
              <li key={i} className="flex flex-col gap-x-4 gap-y-0.5 px-5 py-2.5 text-[14px] sm:flex-row">
                <span className="num w-[150px] shrink-0 text-slate">{entryTime(item.entry, tz)}</span>
                {names ? (
                  <Link href={`/app/admin/${item.userId}`} className="w-[150px] shrink-0 truncate font-medium hover:underline" title={`${item.name}, ${item.workspace}`}>
                    {item.name}
                  </Link>
                ) : null}
                <span className="min-w-0 break-words">{entryText(item.entry)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
