import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth/session";
import { planOf } from "@/lib/billing/usage";
import {
  BONUS_CAP,
  FREE_MONTH_CAP,
  inviteLink,
  LAUNCH_BONUS,
  referralCodeFor,
  referralStats,
  SHARE_BONUS,
  UNLOCKS,
  WELCOME_BONUS,
} from "@/lib/referrals";
import { InviteShare } from "@/components/invite-share";

export const metadata: Metadata = { title: "Invite" };
export const dynamic = "force-dynamic";

export default async function InvitePage() {
  const { db, workspace } = await requireWorkspace();
  const code = await referralCodeFor(db, workspace);
  const stats = await referralStats(db, workspace);
  const free = planOf(workspace).id === "free";

  const steps = [
    { who: "Your friend", gets: `${WELCOME_BONUS} extra Claude actions`, when: "when they sign up with your link" },
    { who: "You", gets: `${LAUNCH_BONUS} bonus Claude actions`, when: "when they create their first launch" },
    { who: "You", gets: "a free month", when: free ? "when they pay. It starts your first paid plan free." : "when they pay. Stripe takes it off your next bill." },
    { who: "You", gets: `${SHARE_BONUS} bonus Claude actions`, when: "once, for posting about Ignita on X" },
  ];

  return (
    <div className="max-w-[860px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Invite founders</h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
        Give a friend {WELCOME_BONUS} Claude actions. Get {LAUNCH_BONUS} when they launch, and a free month when they pay.
      </p>

      <div className="mt-8">
        <InviteShare link={inviteLink(code)} welcomeBonus={WELCOME_BONUS} shareBonus={SHARE_BONUS} sharedOnX={stats.sharedOnX} />
      </div>

      <section className="mt-8">
        <h2 className="text-[18px] font-semibold">How it works</h2>
        <ol className="mt-3 grid gap-2">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-3 rounded-[10px] border border-rule bg-white px-4 py-3 text-[15px]">
              <span className="num font-semibold text-slate">{i + 1}</span>
              <span>
                <span className="font-semibold">{s.who}</span> get{s.who === "You" ? "" : "s"} <span className="font-semibold">{s.gets}</span> {s.when}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-8">
        <h2 className="text-[18px] font-semibold">Your invites</h2>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Joined", value: stats.joined },
            { label: "Launched", value: stats.launched },
            { label: "Paid", value: stats.paid },
            { label: "Free months", value: stats.freeMonths },
          ].map((s) => (
            <div key={s.label} className="rounded-[10px] border border-rule bg-white px-4 py-3">
              <dt className="text-[13px] text-slate">{s.label}</dt>
              <dd className="num mt-1 text-[24px] font-semibold">{s.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[14px] leading-relaxed text-slate">
          You have <span className="num font-semibold text-ink">{stats.bonusActions}</span> bonus Claude actions. They are used after your monthly
          ones and never reset.
          {stats.freeMonthsPending > 0 ? (
            <>
              {" "}
              <span className="font-semibold text-ink">
                {stats.freeMonthsPending} free month{stats.freeMonthsPending === 1 ? "" : "s"}
              </span>{" "}
              wait for your first paid plan.{" "}
              <Link href="/app/billing" className="font-medium text-ink underline underline-offset-4">
                Pick a plan
              </Link>
            </>
          ) : null}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-[18px] font-semibold">Unlocks</h2>
        {free ? (
          <ul className="mt-3 grid gap-2">
            {UNLOCKS.map((u) => {
              const done = stats.launched >= u.friends;
              return (
                <li key={u.feature} className="flex items-center justify-between gap-3 rounded-[10px] border border-rule bg-white px-4 py-3 text-[15px]">
                  <span>
                    <span className="font-semibold">{u.name}</span>
                    <span className="text-slate">
                      {" "}
                      at {u.friends === 1 ? "1 friend who launches" : `${u.friends} friends who launch`}
                    </span>
                  </span>
                  <span className={`num text-[13px] font-semibold ${done ? "text-go" : "text-slate"}`}>
                    {done ? "Unlocked" : `${Math.min(stats.launched, u.friends)} of ${u.friends}`}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-[15px] text-slate">Your plan already includes {UNLOCKS.map((u) => u.name.toLowerCase()).join(", ")}.</p>
        )}
      </section>

      <p className="mt-8 text-[13px] leading-relaxed text-slate">
        Invites can give up to {BONUS_CAP} bonus Claude actions and {FREE_MONTH_CAP} free months per workspace. Inviting your own workspace does not count.
      </p>
    </div>
  );
}
