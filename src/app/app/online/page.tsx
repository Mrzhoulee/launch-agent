import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RefreshEvery } from "@/components/refresh-every";
import { isAdminEmail, requireWorkspace } from "@/lib/auth/session";
import {
  firstPageVisit,
  historySince,
  historyStart,
  onlineNow,
  OWNER_EMAIL,
  pruneClosedTabs,
  type HistoryEntry,
} from "@/lib/presence";
import { formatClock, formatWhen, localDate, timeAgo } from "@/lib/time";

export const metadata: Metadata = { title: "Online now" };
export const dynamic = "force-dynamic";

function when(e: HistoryEntry, tz: string): string {
  if (e.kind === "online" || (e.kind === "claude" && e.count > 1)) {
    const from = formatClock(e.from, tz);
    const to = formatClock(e.to, tz);
    return from === to ? from : `${from} to ${to}`;
  }
  return formatClock("at" in e ? e.at : e.to, tz);
}

function what(e: HistoryEntry): string {
  switch (e.kind) {
    case "online":
      return `Online: ${e.pages.join(", ")}`;
    case "action":
      return e.text;
    case "claude":
      return e.count === 1 ? "Messaged Claude" : `Messaged Claude ${e.count} times`;
    case "signin":
      return "Signed in";
    case "signup":
      return "Signed up";
  }
}

export default async function OnlinePage() {
  const { db, user, workspace } = await requireWorkspace();
  // Only the founder and the emails in ADMIN_EMAILS. Everyone else gets the normal not found page.
  if (user.email.toLowerCase() !== OWNER_EMAIL && !isAdminEmail(user.email)) notFound();
  const now = new Date();
  const tz = workspace.timezone;
  const since = historyStart(now, tz);
  await pruneClosedTabs(db, now);
  const [people, history, pagesFrom] = await Promise.all([onlineNow(db, now), historySince(db, since), firstPageVisit(db)]);
  const sinceLabel =
    localDate(since, tz) === localDate(now, tz) ? `Today since ${formatClock(since, tz)}` : `Since ${formatClock(since, tz)} yesterday`;

  return (
    <div className="max-w-[860px]">
      <RefreshEvery seconds={20} />
      <h1 className="text-[30px] font-semibold tracking-tight">Online now</h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
        Who has Ignita open in a browser tab, and what people did today. Only you can see this page. It updates every 20 seconds.
      </p>

      {people.length === 0 ? (
        <p className="mt-8 text-[15px]">Nobody has Ignita open right now.</p>
      ) : (
        <>
          <p className="num mt-8 text-[15px] font-medium">
            {people.length} {people.length === 1 ? "person" : "people"} online
          </p>
          <ul className="mt-3 divide-y divide-rule rounded-[10px] border border-rule bg-white">
            {people.map((p) => (
              <li key={p.userId} className="px-5 py-4">
                <p className="text-[16px] font-semibold">
                  {p.name}
                  {p.userId === user.id ? <span className="font-normal text-slate"> (you)</span> : null}
                </p>
                <p className="text-[13px] text-slate">
                  {p.email}, {p.workspace}
                </p>
                <ul className="mt-2 flex flex-col gap-1">
                  {p.tabs.map((t) => (
                    <li key={t.id} className="text-[14px]">
                      <span className={t.visible ? "text-go" : "text-slate"}>{t.visible ? "Looking at" : "Open in background:"}</span>{" "}
                      <span className="font-medium">{t.page}</span>
                      {t.launch ? <span> for {t.launch}</span> : null}
                      <span className="num text-slate">, checked in {timeAgo(t.seenAt, now)}</span>
                    </li>
                  ))}
                </ul>
                {p.lastAction ? (
                  <p className="num mt-2 text-[13px] text-slate">
                    Last action {timeAgo(p.lastAction.at, now)}: {p.lastAction.message}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      <section aria-labelledby="history-heading" className="mt-12">
        <h2 id="history-heading" className="text-[20px] font-semibold tracking-tight">
          {sinceLabel}
        </h2>
        {!pagesFrom || pagesFrom > since ? (
          <p className="num mt-1 max-w-[60ch] text-[13px] leading-relaxed text-slate">
            Pages people open are saved from {pagesFrom ? formatWhen(pagesFrom, tz, now).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase()) : "now on"}.
            Before that, this shows sign ups, sign ins, actions and Claude chats.
          </p>
        ) : null}
        {history.length === 0 ? (
          <p className="mt-4 text-[15px]">No activity yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-rule rounded-[10px] border border-rule bg-white">
            {history.map((p) => (
              <li key={p.userId} className="px-5 py-4">
                <p className="text-[16px] font-semibold">
                  {p.name}
                  {p.userId === user.id ? <span className="font-normal text-slate"> (you)</span> : null}
                </p>
                <p className="text-[13px] text-slate">
                  {p.email}
                  {p.workspace ? `, ${p.workspace}` : ""}
                </p>
                <ul className="mt-2 flex flex-col gap-1">
                  {p.entries.map((e, i) => (
                    <li key={i} className="flex gap-3 text-[14px]">
                      <span className="num w-[150px] shrink-0 text-slate">{when(e, tz)}</span>
                      <span className="min-w-0">{what(e)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
