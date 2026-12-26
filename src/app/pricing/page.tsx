import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { FOUNDING, foundingActive, foundingPrice, usd } from "@/lib/billing/founding";
import { EVERY_PLAN, limitText, PLAN_IDS, PLANS, toolsText } from "@/lib/billing/plans";
import { FREE_MONTH_CAP, LAUNCH_BONUS, WELCOME_BONUS } from "@/lib/referrals";
import { Mark } from "@/components/mark";
import { SupportLink } from "@/components/support-link";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Start free. Paid plans from $9 a month, with every tool.",
};
export const dynamic = "force-dynamic";

const FAQ = [
  { q: "What is a Claude action?", a: "Each time Claude writes, plans, rewrites, reads a page or answers a message for you. Approving, editing and scheduling are free and unlimited." },
  { q: "Do I need a card for the free plan?", a: "No. Create your workspace and try Claude on one launch for free. Upgrade when you need more." },
  { q: "Can I cancel any time?", a: "Yes. Cancel from the Billing page and you keep your plan until the end of the period you paid for." },
  {
    q: "Can I get free months?",
    a: `Yes. Invite a founder with your link and you get a free month when they pay, up to ${FREE_MONTH_CAP}. They start with ${WELCOME_BONUS} extra Claude actions, and you get ${LAUNCH_BONUS} when they create their first launch.`,
  },
  { q: "What happens if I run out of Claude actions?", a: "Nothing breaks. Claude pauses writing until the 1st of next month, or until you upgrade. Everything already approved still goes out." },
];

export default async function PricingPage() {
  const session = await getSession();
  const start = session ? "/app/billing" : "/signup";
  const offer = foundingActive();

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-[1180px] items-center justify-between px-5 py-5">
        <Link href="/" className="flex items-center gap-2.5 text-[16px] font-semibold tracking-tight">
          <Mark size={24} />
          Ignita
        </Link>
        <nav className="flex items-center gap-2">
          {session ? (
            <Link href="/app" className="btn btn-ink">
              Open your queue
            </Link>
          ) : (
            <>
              <Link href="/login" className="btn btn-text">
                Sign in
              </Link>
              <Link href="/signup" className="btn btn-ink">
                Start free
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="mx-auto max-w-[1180px] px-5 pt-10 pb-20">
        <h1 className="text-[40px] leading-tight font-semibold tracking-tight sm:text-[52px]">Simple pricing</h1>
        <p className="mt-3 max-w-[56ch] text-[18px] leading-relaxed text-slate">
          Start free. Paid plans get every tool and more Claude actions. Pay yearly and get two months free.
        </p>
        {offer ? (
          <p className="mt-5 max-w-[68ch] rounded-[10px] border border-dawn bg-dawn/15 px-4 py-3 text-[15px] leading-snug">
            <span className="font-semibold">Founding offer: {FOUNDING.percentOff}% off any plan, forever.</span> Code{" "}
            <span className="font-semibold tracking-wide">{FOUNDING.code}</span> is applied for you at checkout, monthly or yearly. Subscribe by{" "}
            {FOUNDING.endsLabel} to keep it.
          </p>
        ) : null}

        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PLAN_IDS.map((id) => {
            const plan = PLANS[id];
            const popular = id === "pro";
            return (
              <li key={id} className={`flex flex-col rounded-[12px] border bg-white px-5 py-6 ${popular ? "border-ink" : "border-rule"}`}>
                <p className="flex items-center justify-between text-[17px] font-semibold">
                  {plan.name}
                  {popular ? <span className="rounded-full bg-dawn px-2 py-0.5 text-[12px] font-semibold text-night">Most popular</span> : null}
                </p>
                {offer && id !== "free" ? (
                  <>
                    <p className="num mt-2 text-[14px] text-slate">
                      <s>${plan.monthly} a month</s>
                    </p>
                    <p className="num text-[34px] font-semibold tracking-tight">
                      {usd(foundingPrice(plan.monthly))}
                      <span className="text-[15px] font-normal text-slate"> a month</span>
                    </p>
                    <p className="num text-[13px] text-slate">
                      or {usd(foundingPrice(plan.yearly))} a year, with {FOUNDING.code}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="num mt-2 text-[34px] font-semibold tracking-tight">
                      ${plan.monthly}
                      <span className="text-[15px] font-normal text-slate">{id === "free" ? "" : " a month"}</span>
                    </p>
                    <p className="num text-[13px] text-slate">{id === "free" ? "Free forever" : `or $${plan.yearly} a year`}</p>
                  </>
                )}
                <p className="mt-3 text-[15px] leading-snug text-slate">{plan.blurb}</p>
                <ul className="num mt-5 space-y-1.5 text-[15px]">
                  <li>
                    {limitText(plan.launches)} {plan.launches === 1 ? "launch" : "launches"} at a time
                  </li>
                  <li>{limitText(plan.claudeActions)} Claude actions a month</li>
                  <li>{toolsText(plan)}</li>
                  <li>
                    {limitText(plan.seats)} {plan.seats === 1 ? "person" : "people"}
                  </li>
                </ul>
                <div className="mt-auto pt-6">
                  <Link href={start} className={`btn w-full ${popular ? "btn-ink" : "btn-quiet"}`}>
                    {id === "free" ? "Start free" : offer ? `Get ${plan.name} for ${usd(foundingPrice(plan.monthly))}` : `Get ${plan.name}`}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>

        <p className="mt-6 text-[15px] text-slate">Every plan includes: {EVERY_PLAN.join(", ").toLowerCase()}.</p>

        <section aria-labelledby="faq-heading" className="mt-16 max-w-[760px]">
          <h2 id="faq-heading" className="text-[26px] font-semibold tracking-tight">
            Questions
          </h2>
          <dl className="mt-6 space-y-6">
            {FAQ.map((f) => (
              <div key={f.q} className="border-t border-rule pt-4">
                <dt className="text-[17px] font-semibold">{f.q}</dt>
                <dd className="mt-1 text-[16px] leading-relaxed text-slate">{f.a}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-4 px-5 py-8 text-[14px] text-slate">
          <span>Ignita. Powered by Claude.</span>
          <Link href="/terms" className="underline underline-offset-4 hover:text-ink">
            Terms
          </Link>
          <Link href="/privacy" className="underline underline-offset-4 hover:text-ink">
            Privacy
          </Link>
          <span>
            Support: <SupportLink />
          </span>
        </div>
      </footer>
    </div>
  );
}
