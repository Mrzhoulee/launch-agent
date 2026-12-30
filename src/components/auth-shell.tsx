import Link from "next/link";
import { Mark } from "./mark";
import { RingScene } from "./ring-scene";

const NEXT = ["Paste your product link", "Claude reads your site", "Get your plan, day by day", "Approve your first drafts"];

/**
 * Sign up, sign in and invites: the form on paper, next to the coil. On a computer the ring has room for words: with
 * steps it holds what happens after sign up, and with leadInRing it holds the lead.
 */
export function AuthShell({ title, lead, children, steps, leadInRing }: { title: string; lead?: string; children: React.ReactNode; steps?: boolean; leadInRing?: boolean }) {
  return (
    <div className="site on-night relative flex min-h-dvh flex-col overflow-hidden">
      <RingScene look={steps ? "signup" : "login"} />
      <header className="shell relative z-[1] flex items-center justify-between py-5">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2.5 text-[17px] font-bold tracking-tight">
          <Mark size={28} />
          Ignita
        </Link>
        <div data-coil className="my-1 size-[84px] lg:hidden" />
      </header>
      <main className="shell relative z-[1] grid flex-1 items-center gap-x-16 pt-2 pb-14 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <section className="auth on-day w-full rounded-[14px] p-[clamp(22px,3vw,36px)] shadow-[0_40px_80px_-34px_rgb(4_7_20/0.9)] max-lg:mx-auto max-lg:max-w-[480px]">
          <h1 className="d3 text-[clamp(30px,2.9vw,40px)]">{title}</h1>
          {lead ? <p className={`mt-3 text-[16px] leading-[1.5] text-muted ${leadInRing ? "lg:hidden" : ""}`}>{lead}</p> : null}
          <div className="mt-6">{children}</div>
        </section>
        <div data-coil className="hidden h-full max-h-[760px] place-items-center lg:grid">
          {steps ? (
            <section aria-label="What happens next">
              <ol className="d3 grid gap-4 text-[clamp(20px,1.75vw,25px)]">
                {NEXT.map((step, i) => (
                  <li key={step} className="flex gap-3">
                    <span className="w-[0.9em] flex-none text-dawn">{i + 1}</span>
                    {step}
                  </li>
                ))}
              </ol>
            </section>
          ) : leadInRing ? (
            <p className="d3 max-w-[11ch] text-center text-[clamp(26px,2.5vw,38px)]">{lead}</p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
