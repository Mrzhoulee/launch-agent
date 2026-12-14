import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RefreshEvery } from "@/components/refresh-every";
import { isAdminEmail, requireWorkspace } from "@/lib/auth/session";
import { onlineNow, OWNER_EMAIL, pruneClosedTabs } from "@/lib/presence";
import { timeAgo } from "@/lib/time";

export const metadata: Metadata = { title: "Online now" };
export const dynamic = "force-dynamic";

export default async function OnlinePage() {
  const { db, user } = await requireWorkspace();
  // Only the founder and the emails in ADMIN_EMAILS. Everyone else gets the normal not found page.
  if (user.email.toLowerCase() !== OWNER_EMAIL && !isAdminEmail(user.email)) notFound();
  const now = new Date();
  await pruneClosedTabs(db, now);
  const people = await onlineNow(db, now);

  return (
    <div className="max-w-[860px]">
      <RefreshEvery seconds={20} />
      <h1 className="text-[30px] font-semibold tracking-tight">Online now</h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
        Signed up people with Ignita open in a browser tab. Only you can see this page. It updates every 20 seconds.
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
    </div>
  );
}
