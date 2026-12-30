import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { FOUNDING, foundingActive } from "@/lib/billing/founding";
import { EVERY_PLAN } from "@/lib/billing/plans";
import { liveTools } from "@/lib/integrations/live";
import { FREE_MONTH_CAP, LAUNCH_BONUS, WELCOME_BONUS } from "@/lib/referrals";
import { Faq } from "@/components/home/faq";
import { PricingTable } from "@/components/home/pricing-table";
import { Mark } from "@/components/mark";
import { RingScene } from "@/components/ring-scene";
import { SupportLink } from "@/components/support-link";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Start free. Paid plans from $9 a month, with every tool.",
};
export const dynamic = "force-dynamic";

const FAQ: Array<[string, string]> = [
  [
    "What is a Claude action?",
    "Each time Claude writes, plans, rewrites, reads a page or answers a message for you. Approving, editing and scheduling are free and unlimited.",
  ],
  ["Do I need a card for the free plan?", "No. Create your workspace and try Claude on one launch for free. Upgrade when you need more."],
  ["Can I cancel any time?", "Yes. Cancel from the Billing page and you keep your plan until the end of the period you paid for."],
  [
    "Can I get free months?",
    `Yes. Invite a founder with your link and you get a free month when they pay, up to ${FREE_MONTH_CAP}. They start with ${WELCOME_BONUS} extra Claude actions, and you get ${LAUNCH_BONUS} when they create their first launch.`,
  ],
  [
    "What happens if I run out of Claude actions?",
    "Nothing breaks. Claude pauses writing until the 1st of next month, or until you upgrade. Everything already approved still goes out.",
  ],
];

export default async function PricingPage() {
  const session = await getSession();
  const start = session ? "/app/billing" : "/signup";
  const offer = foundingActive();

  return (
    <div className="site relative overflow-x-clip">
      <RingScene loops={liveTools().length} />
      <div data-day="" className="on-day min-h-dvh">
        <header className="shell relative z-[1] flex items-center justify-between gap-4 py-5 text-[15px] font-medium">
          <Link href="/" className="flex min-h-11 items-center gap-2.5 text-[17px] font-bold tracking-tight">
            <Mark size={28} />
            Ignita
          </Link>
          <nav aria-label="Main" className="flex items-center gap-6">
            {session ? (
              <Link href="/app" className="cta cta-dark min-h-11 px-5 text-[15px]">
                Open your queue
              </Link>
            ) : (
              <>
                <Link href="/login">Sign in</Link>
                <Link href="/signup" className="cta cta-dark min-h-11 px-5 text-[15px]">
                  Start free
                </Link>
              </>
            )}
          </nav>
        </header>

        <main className="coil-behind relative z-[1]">
          <section data-scene="pricing" className="relative pt-[clamp(28px,6vh,72px)] pb-[clamp(72px,11vh,120px)]">
            <div data-coil className="absolute top-2 right-0 hidden size-[300px] lg:block" />
            <div className="shell">
              <h1 className="d2 max-w-[15ch]">{offer ? "Half price for as long as you stay" : "Start free, pay when you need more"}</h1>
              <p className="mt-5 max-w-[60ch] text-[18px] leading-[1.52]">
                {offer ? (
                  <>
                    Subscribe by {FOUNDING.endsLabel} and code <b className="font-bold">{FOUNDING.code}</b> takes {FOUNDING.percentOff}% off any paid plan. It is
                    applied for you at checkout, monthly or yearly.{" "}
                  </>
                ) : null}
                Paid plans get every tool and more Claude actions. Pay yearly and get two months free.
              </p>
              <div className="mt-14">
                <PricingTable start={start} offer={offer} heading="h2" />
              </div>
              <p className="mt-10 max-w-[76ch] text-[16px] leading-[1.55] text-muted">Every plan includes: {EVERY_PLAN.join(", ").toLowerCase()}.</p>
            </div>
          </section>

          <section aria-labelledby="faq-heading" className="border-t border-line py-[clamp(72px,11vh,120px)]">
            <div className="shell grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <h2 id="faq-heading" className="d2">
                Questions
              </h2>
              <Faq items={FAQ} />
            </div>
          </section>
        </main>

        <footer className="relative z-[1] border-t border-line">
          <div className="shell flex flex-wrap items-center gap-x-7 gap-y-3 py-8 text-[15px]">
            <span className="text-muted">Ignita. Powered by Claude.</span>
            <Link href="/terms" className="link">
              Terms
            </Link>
            <Link href="/privacy" className="link">
              Privacy
            </Link>
            <span>
              Support: <SupportLink className="link" />
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
