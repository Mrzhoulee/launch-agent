import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { FOUNDING, foundingActive, foundingPrice, usd } from "@/lib/billing/founding";
import { limitText, PLAN_IDS, PLANS, toolsText } from "@/lib/billing/plans";
import { appUrl, hasGoogleOAuth } from "@/lib/config";
import { CATALOG } from "@/lib/integrations/catalog";
import { FREE_MONTH_CAP, LAUNCH_BONUS, WELCOME_BONUS } from "@/lib/referrals";
import { liveTools } from "@/lib/integrations/live";
import { INTEGRATION_IDS } from "@/lib/types";
import { CopyPrompt } from "@/components/copy-prompt";
import { GoogleStart } from "@/components/google-start";
import { Mark } from "@/components/mark";
import { SupportLink } from "@/components/support-link";
import { RingScene } from "@/components/ring-scene";
import { ScanForm } from "@/components/scan-form";
import { SCAN_CHECK_INFO } from "@/lib/agent/scan-info";

export const dynamic = "force-dynamic";

const LIGHT =
  "inline-flex min-h-14 items-center gap-3 rounded-full bg-mist px-7 text-[16px] font-semibold text-void shadow-[0_18px_50px_-14px_rgb(242_181_98/0.45)] transition-colors hover:bg-white";
const GHOST =
  "inline-flex min-h-14 items-center rounded-full border border-mist/30 bg-void/70 px-[26px] text-[16px] font-medium text-mist transition-colors hover:border-mist/60";
const KICKER = "text-[12px] tracking-[0.22em] text-mist/65 uppercase";
const H2 = "font-serif text-[clamp(44px,5.4vw,76px)] leading-[0.98] tracking-[-0.02em] text-balance";
const GLASS = "border border-white/10 bg-[rgb(12_13_22/0.55)] backdrop-blur-[16px]";
const SHADOW = "[text-shadow:0_2px_24px_rgb(5_6_11/0.95)]";

const PROBLEMS: Array<[string, string]> = [
  ["You posted once, then went back to building.", "Claude plans fresh posts every week, each with a new angle."],
  ["Outreach takes hours you do not have.", "A personal email for every contact, written for you to approve."],
  ["Questions and comments pile up while you build.", "Claude drafts every reply from what it knows about your product."],
];

const STEPS: Array<[string, string]> = [
  ["Paste your link", "Claude reads your product page and works out who it is for."],
  ["Get your plan", "Day by day: posts, emails, listings and replies across your tools."],
  ["Approve from anywhere", "Approve, edit or skip each draft. Nothing goes out without your OK."],
  ["It goes out on time", "Approved work goes out at its time, even with your laptop closed."],
];

/** Where launches get seen first, then everything else in catalog order. */
const FIRST_TOOLS = ["x", "linkedin", "threads", "bluesky", "reddit", "hacker_news", "product_hunt"];

export default async function Home() {
  const session = await getSession();
  const google = !session && hasGoogleOAuth();
  const live = liveTools();
  const tools = [...live].sort((a, b) => rank(a) - rank(b)).map((id) => CATALOG[id].name);
  const start = session ? "/app/billing" : "/signup";
  const offer = foundingActive();
  const paid = PLAN_IDS.filter((id) => id !== "free").map((id) => PLANS[id]);
  const rewards: Array<[string, string, string]> = [
    ["They sign up", `${WELCOME_BONUS} actions`, "Your friend starts with extra Claude actions."],
    ["They launch", `${LAUNCH_BONUS} actions`, "You get the same when they create their first launch."],
    ["They pay", "1 month free", `Yours for every friend who pays, up to ${FREE_MONTH_CAP} months.`],
  ];
  const faq: Array<[string, string]> = [
    ["Does it post without asking me?", "No. Every draft waits in your queue until you approve it. You can let a tool send on its own if you want, and quiet hours always apply."],
    ["My product is already live. Is this for me?", "Yes. Pick a growth push and Claude plans four steady weeks of posts, outreach and replies, then plans the next four when they end."],
    ["Which tools does it work with?", `${live.length} tools, including X, LinkedIn, Reddit, Gmail, Product Hunt, Slack, HubSpot, Buffer and WordPress.`],
    ["Do I need to keep my laptop open?", "No. Ignita runs in the cloud every few minutes, drafts ahead and sends approved work at its time."],
    [
      "What does it cost?",
      offer
        ? `Free to start with one launch and ${PLANS.free.claudeActions} Claude actions. Paid plans start at ${usd(foundingPrice(PLANS.starter.monthly))} a month with code ${FOUNDING.code}, normally $${PLANS.starter.monthly}.`
        : `Free to start with one launch and ${PLANS.free.claudeActions} Claude actions. Paid plans start at $${PLANS.starter.monthly} a month.`,
    ],
    ...(offer
      ? ([
          [
            "How does the founding price work?",
            `Subscribe to any paid plan by ${FOUNDING.endsLabel} and code ${FOUNDING.code} takes ${FOUNDING.percentOff}% off. It is applied for you at checkout, monthly or yearly, and you keep the founding price for as long as you stay subscribed.`,
          ],
        ] satisfies Array<[string, string]>)
      : []),
  ];

  const ctas = session ? (
    <Link href="/app" className={LIGHT}>
      Open your queue
      <Arrow />
    </Link>
  ) : google ? (
    <>
      <GoogleStart className={LIGHT}>
        Continue with Google
        <Arrow />
      </GoogleStart>
      <Link href="/signup" className={GHOST}>
        Sign up with email
      </Link>
    </>
  ) : (
    <Link href="/signup" className={LIGHT}>
      Plan my launch free
      <Arrow />
    </Link>
  );
  return (
    <div className="lobby relative min-h-dvh overflow-x-clip bg-void text-mist">
      <RingScene />

      <header className="fixed inset-x-0 top-0 z-30 bg-linear-to-b from-void/90 to-transparent">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-[clamp(18px,4vw,32px)] pt-[18px] pb-7">
          <Link href="/" className="flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
            <Mark size={28} />
            Ignita
          </Link>
          <p className="hidden text-[12px] tracking-[0.2em] text-mist/60 uppercase md:block">AI distribution for founders</p>
          <nav className="flex items-center gap-5 text-[14.5px]">
            <a href="#scan" className="hidden text-mist/80 transition-colors hover:text-white sm:inline">
              Free scan
            </a>
            <a href="#invite" className="hidden text-mist/80 transition-colors hover:text-white sm:inline">
              Invite
            </a>
            <a href="#pricing" className="hidden text-mist/80 transition-colors hover:text-white sm:inline">
              Pricing
            </a>
            {session ? (
              <Link href="/app" className="inline-flex min-h-11 items-center rounded-full bg-mist px-5 font-semibold text-void hover:bg-white">
                Open your queue
              </Link>
            ) : (
              <>
                <Link href="/login" className="text-mist/80 transition-colors hover:text-white">
                  Sign in
                </Link>
                <Link href="/signup" className="inline-flex min-h-11 items-center rounded-full bg-mist px-5 font-semibold text-void hover:bg-white">
                  Start free
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="relative z-[1]">
        <section id="top" data-scene="hero" className="relative flex min-h-[900px] flex-col items-center px-6 pt-[128px] pb-[260px] text-center">
          <p className={`rise ${KICKER}`}>Launch plans and growth pushes, run by Claude</p>
          <h1 className="rise rise-1 mt-6 max-w-[1100px] font-serif text-[clamp(42px,5.4vw,80px)] leading-[0.98] tracking-[-0.02em] text-balance [text-shadow:0_4px_40px_rgb(5_6_11/0.9)]">
            Find people who <em className="text-dawn">need</em> your product, and the first message to send them.
          </h1>
          <p className={`rise rise-2 mt-6 max-w-[56ch] text-[18px] text-balance leading-[1.6] text-mist/80 ${SHADOW}`}>
            Paste your link. Ignita finds people posting about the problem you solve, writes a first message about each one, and plans your posts. You
            approve everything.
          </p>
          <div className="rise rise-3 mt-8 flex flex-wrap justify-center gap-3">{ctas}</div>
          <CopyPrompt origin={appUrl()} className="rise rise-3 mt-7 w-full max-w-[820px]" />
          <p className={`rise rise-4 mt-4 text-[13px] text-mist/65 ${SHADOW}`}>
            Your first launch plan is free. No card needed.{" "}
            <a href="#scan" className="text-dawn underline underline-offset-4 hover:text-white">
              Or scan your product free
            </a>
          </p>
          <p className={`rise rise-4 mt-3 max-w-[64ch] text-[13.5px] leading-[1.55] text-balance text-mist/75 ${SHADOW}`}>
            Ignita is new. I ran its own Product Hunt launch through it on <span className="whitespace-nowrap">Dec 21</span> and will post
            the real numbers here, good or bad.
            <span className="whitespace-nowrap"> Otto, founder</span>
          </p>

          <div className="rise rise-4 absolute bottom-[52px] left-8 hidden max-w-[320px] text-left md:block">
            <p className="font-serif text-[25px] leading-[1.15]">Launched and nobody came?</p>
            <p className="mt-2.5 text-[13.5px] leading-[1.6] text-mist/70">Ignita keeps showing up for your product every week, on every channel your users read.</p>
          </div>
          <div className="rise rise-4 absolute right-8 bottom-[52px] hidden flex-col items-center gap-3 text-[11px] tracking-[0.24em] text-mist/60 uppercase md:flex">
            Scroll
            <span className="relative h-[54px] w-px overflow-hidden bg-mist/15">
              <span className="cue absolute inset-0 bg-mist" />
            </span>
          </div>
        </section>

        <section id="scan" className="scroll-mt-20 px-6 py-24">
          <div className={`reveal mx-auto max-w-[880px] rounded-[24px] px-[clamp(20px,4vw,48px)] py-12 text-center ${GLASS}`}>
            <p className="text-[12px] tracking-[0.22em] text-dawn uppercase">Free product scan</p>
            <h2 className="mt-4 font-serif text-[clamp(36px,4.4vw,60px)] leading-[1] tracking-[-0.02em] text-balance">
              Will your product <em className="text-dawn">get users?</em>
            </h2>
            <p className="mx-auto mt-5 max-w-[56ch] text-[16.5px] leading-[1.6] text-mist/75">
              Paste your link. Claude reads your page and scores it on six checks, with honest feedback and one fix for each. No sign up.
            </p>
            <ul className="mx-auto mt-6 flex max-w-[640px] flex-wrap justify-center gap-2">
              {Object.values(SCAN_CHECK_INFO).map((c) => (
                <li key={c.label} className="rounded-full border border-mist/20 px-3 py-1 text-[13px] text-mist/80">
                  {c.label}
                </li>
              ))}
            </ul>
            <div className="mx-auto mt-8 max-w-[640px] text-left">
              <ScanForm />
            </div>
          </div>
        </section>

        <section data-scene="ring" className="flex min-h-[1000px] items-center justify-center px-6 py-20 text-center">
          <div className="reveal max-w-[290px]">
            <p className="text-[12px] tracking-[0.22em] text-dawn uppercase">What Ignita does</p>
            <p className="mt-4 font-serif text-[29px] leading-[1.1] text-balance">Reads your product. Plans every day. Writes every post, email and reply.</p>
            <p className="mt-4 text-[14px] leading-[1.6] text-mist/75">You approve from your laptop or your phone, and it goes out on time.</p>
          </div>
        </section>

        <section data-scene="problem" className="flex min-h-[960px] items-center">
          <div className="mx-auto w-full max-w-[1320px] px-[clamp(20px,4vw,32px)] py-20">
            <div className="max-w-[600px]">
              <p className={`reveal ${KICKER}`}>The problem</p>
              <h2 className={`reveal mt-[18px] ${H2}`}>
                Most launches fade after <em className="text-dawn">day one.</em>
              </h2>
              <p className="reveal mt-[22px] max-w-[44ch] text-[17px] leading-[1.6] text-mist/75">Not because the product is bad. Because nobody keeps showing up for it.</p>
              <div className="mt-9 flex flex-col gap-3">
                {PROBLEMS.map(([before, after]) => (
                  <div key={before} className={`reveal flex flex-wrap items-baseline gap-x-[18px] gap-y-1.5 rounded-2xl px-5 py-[18px] ${GLASS}`}>
                    <span className="flex-[1_1_200px] text-[14.5px] text-mist/65">{before}</span>
                    <span className="flex-[1_1_240px] text-[15.5px] font-medium">{after}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section data-scene="how" className="flex min-h-[1000px] items-center">
          <div className="mx-auto flex w-full max-w-[1320px] justify-end px-[clamp(20px,4vw,32px)] py-20">
            <div className="w-full max-w-[620px]">
              <p className={`reveal ${KICKER}`}>How it works</p>
              <h2 className={`reveal mt-[18px] ${H2}`}>
                Paste a link. Approve. <em className="text-dawn">That is it.</em>
              </h2>
              <ol className="mt-10">
                {STEPS.map(([title, body], i) => (
                  <li key={title} className={`reveal flex gap-6 border-t border-mist/15 py-[22px] ${i === STEPS.length - 1 ? "border-b" : ""}`}>
                    <span className="min-w-[52px] font-serif text-[38px] leading-none text-dawn">{String(i + 1).padStart(2, "0")}</span>
                    <span>
                      <b className="block text-[18px] font-semibold">{title}</b>
                      <span className="mt-1.5 block text-[15px] leading-[1.55] text-mist/70">{body}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section data-scene="product" className="px-6 pt-40 pb-[130px]">
          <div className="mx-auto max-w-[1100px]">
            <div className="reveal mx-auto max-w-[760px] text-center">
              <p className={KICKER}>Your queue</p>
              <h2 className={`mt-[18px] ${H2}`}>
                Every draft waits for <em className="text-dawn">your OK.</em>
              </h2>
              <p className="mx-auto mt-[22px] max-w-[46ch] text-[17px] leading-[1.6] text-mist/75">
                Approve, edit or skip from anywhere. Approved work goes out at its time, with quiet hours and a pause switch always on your side.
              </p>
            </div>
            <QueuePreview />
          </div>
        </section>

        <section data-scene="modes" className="flex min-h-[920px] items-center">
          <div className="mx-auto w-full max-w-[1200px] px-[clamp(20px,4vw,32px)] py-20">
            <div className="reveal text-center">
              <p className={KICKER}>Two ways to run it</p>
              <h2 className={`mt-[18px] ${H2}`}>
                Launching soon, or <em className="text-dawn">already live.</em>
              </h2>
            </div>
            <div className="mt-14 flex flex-wrap gap-[18px]">
              <div className={`reveal min-w-0 flex-[1_1_400px] rounded-[22px] p-[34px] ${GLASS}`}>
                <p className="text-[12px] tracking-[0.2em] text-mist/65 uppercase">Launching soon</p>
                <h3 className="mt-3.5 font-serif text-[44px] leading-none">Launch plan</h3>
                <p className="mt-3.5 text-[15.5px] leading-[1.6] text-mist/75">
                  Built around your launch day. Teasers, early access invites, Product Hunt and Hacker News, launch day posts, then a week of follow up.
                </p>
              </div>
              <div className="reveal min-w-0 flex-[1_1_400px] rounded-[22px] border border-dawn/40 bg-[rgb(40_30_18/0.45)] p-[34px] backdrop-blur-[16px]">
                <p className="flex items-center gap-2.5 text-[12px] tracking-[0.2em] text-dawn uppercase">
                  Already live
                  <span className="rounded-full bg-dawn px-2 py-0.5 text-[11px] font-bold tracking-[0.05em] text-void">New</span>
                </p>
                <h3 className="mt-3.5 font-serif text-[44px] leading-none">Growth push</h3>
                <p className="mt-3.5 text-[15.5px] leading-[1.6] text-mist/75">
                  For a product that is already live. Four steady weeks of posts, outreach, community replies and listings. When they end, Claude plans
                  the next four.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section data-scene="tools" className="flex min-h-[940px] items-center">
          <div className="mx-auto flex w-full max-w-[1320px] justify-end px-[clamp(20px,4vw,32px)] py-20">
            <div className="w-full max-w-[800px]">
              <p className={`reveal ${KICKER}`}>Works where your users are</p>
              <h2 className={`reveal mt-[18px] ${H2}`}>
                {live.length} tools. <em className="text-dawn">One queue.</em>
              </h2>
              <ul className="names reveal mt-10 flex flex-wrap gap-x-6 gap-y-1 font-serif text-[clamp(28px,3vw,42px)] leading-[1.16] text-mist/55">
                {tools.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="pricing" data-scene="pricing" className="scroll-mt-20 px-6 pt-[150px] pb-[140px]">
          <div className="mx-auto max-w-[1200px]">
            <div className="reveal text-center">
              <p className={KICKER}>{offer ? "Founding pricing" : "Pricing"}</p>
              {offer ? (
                <>
                  <h2 className={`mt-[18px] ${H2}`}>
                    Half price for founders. <em className="text-dawn">Locked in forever.</em>
                  </h2>
                  <p className={`mx-auto mt-6 max-w-[58ch] text-[16px] leading-[1.6] text-mist/75 ${SHADOW}`}>
                    Code <span className="font-semibold tracking-wide text-dawn">{FOUNDING.code}</span> takes {FOUNDING.percentOff}% off any paid plan, and
                    it is applied for you at checkout. Subscribe by {FOUNDING.endsLabel} and you keep the founding price for as long as you stay.
                  </p>
                </>
              ) : (
                <h2 className={`mt-[18px] ${H2}`}>
                  Start free. Upgrade <em className="text-dawn">when it works.</em>
                </h2>
              )}
            </div>
            <ul className="mt-14 flex flex-wrap gap-3.5">
              {PLAN_IDS.map((id) => {
                const plan = PLANS[id];
                const popular = id === "pro";
                return (
                  <li
                    key={id}
                    className={`reveal flex min-w-0 flex-[1_1_240px] flex-col rounded-[20px] p-7 backdrop-blur-[16px] ${popular ? "border border-dawn/45 bg-[rgb(40_30_18/0.5)]" : "border border-white/10 bg-[rgb(12_13_22/0.55)]"}`}
                  >
                    <p className="flex items-center justify-between gap-2 text-[15px] font-semibold">
                      <span className={popular ? "text-dawn" : ""}>{plan.name}</span>
                      {popular ? <span className="rounded-full bg-dawn px-2 py-0.5 text-[11px] font-bold text-void">Most popular</span> : null}
                    </p>
                    {offer && id !== "free" ? (
                      <>
                        <p className="num mt-3.5 text-[15px] text-mist/55">
                          <s>${plan.monthly} a month</s>
                        </p>
                        <p className="num mt-1 font-serif text-[56px] leading-none text-dawn">
                          {usd(foundingPrice(plan.monthly))}
                          <span className="font-sans text-[14px] text-mist/65"> a month</span>
                        </p>
                        <p className="mt-2 text-[12.5px] font-semibold tracking-wide text-dawn">With code {FOUNDING.code}, forever</p>
                      </>
                    ) : (
                      <p className="num mt-3.5 font-serif text-[56px] leading-none">
                        ${plan.monthly}
                        {id === "free" ? null : <span className="font-sans text-[14px] text-mist/65"> a month</span>}
                      </p>
                    )}
                    <p className="mt-2.5 text-[14px] leading-[1.5] text-mist/65">{plan.blurb}</p>
                    <ul className="num mt-5 mb-[26px] flex flex-col gap-2 text-[14px] text-mist/85">
                      <li>
                        {limitText(plan.launches)} {plan.launches === 1 ? "launch" : "launches"} at a time
                      </li>
                      <li>{limitText(plan.claudeActions)} Claude actions a month</li>
                      <li>{toolsText(plan)}</li>
                      <li>
                        {limitText(plan.seats)} {plan.seats === 1 ? "person" : "people"}
                      </li>
                    </ul>
                    <Link
                      href={start}
                      className={`mt-auto flex min-h-[46px] items-center justify-center rounded-full text-[14.5px] font-semibold transition-colors ${popular ? "bg-dawn text-void hover:bg-[#f6c57f]" : "border border-mist/30 text-mist hover:border-mist/60"}`}
                    >
                      {id === "free" ? "Start free" : offer ? `Get ${plan.name} for ${usd(foundingPrice(plan.monthly))}` : `Choose ${plan.name}`}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="mt-6 text-center text-[14px] text-mist/65">
              {offer
                ? `Yearly is half off too: ${paid.map((plan) => `${plan.name} ${usd(foundingPrice(plan.yearly))}`).join(", ")} a year, normally ${paid.map((plan) => `$${plan.yearly}`).join(", ")}.`
                : "Pay yearly and get two months free."}{" "}
              <Link href="/pricing" className="text-mist underline underline-offset-4">
                See every plan detail
              </Link>
            </p>
          </div>
        </section>

        <section id="invite" className="scroll-mt-20 px-6 py-[100px]">
          <div className="mx-auto max-w-[1100px]">
            <div className="reveal text-center">
              <p className={KICKER}>Invite a founder</p>
              <h2 className={`mt-[18px] ${H2}`}>
                Give {WELCOME_BONUS}. Get {LAUNCH_BONUS}. <em className="text-dawn">Then a free month.</em>
              </h2>
            </div>
            <ol className="mt-12 flex flex-wrap gap-3.5">
              {rewards.map(([when, what, detail]) => (
                <li key={when} className={`reveal min-w-0 flex-[1_1_260px] rounded-[20px] p-7 ${GLASS}`}>
                  <p className="text-[14px] text-mist/65">{when}</p>
                  <p className="num mt-2 font-serif text-[40px] leading-none text-dawn">{what}</p>
                  <p className="mt-3 text-[15px] leading-[1.55] text-mist/75">{detail}</p>
                </li>
              ))}
            </ol>
            <div className="reveal mt-9 flex justify-center">
              <Link href={session ? "/app/invite" : "/signup"} className={GHOST}>
                {session ? "Get my invite link" : "Sign up and get your link"}
              </Link>
            </div>
          </div>
        </section>

        <section data-scene="faq" className="px-6 py-[120px]">
          <div className="mx-auto max-w-[820px]">
            <h2 className="reveal text-center font-serif text-[clamp(40px,4.6vw,60px)] leading-none">Questions</h2>
            <div className="mt-9 border-t border-mist/15">
              {faq.map(([q, a], i) => (
                <details key={q} open={i === 0} className="group border-b border-mist/15">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-6 text-[18px] font-medium [&::-webkit-details-marker]:hidden">
                    {q}
                    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="flex-none text-dawn transition-transform duration-300 group-open:rotate-45">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </summary>
                  <p className="mb-6 max-w-[64ch] text-[15.5px] leading-[1.65] text-mist/70">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section data-scene="footer" className="relative flex min-h-[900px] flex-col items-center px-[clamp(20px,4vw,32px)] pt-32 pb-8 text-center">
          <h2 className="reveal max-w-[900px] font-serif text-[clamp(48px,6vw,88px)] leading-[0.95] tracking-[-0.025em] text-balance [text-shadow:0_4px_40px_rgb(5_6_11/0.9)]">
            Your distribution can start <em className="text-dawn">running today.</em>
          </h2>
          <div className="reveal mt-9 flex flex-wrap justify-center gap-3">{ctas}</div>
          <p className={`mt-4 text-[13px] text-mist/65 ${SHADOW}`}>Your first launch plan is free. No card needed.</p>
          <footer className={`mt-auto flex w-full max-w-[1320px] flex-wrap items-end justify-between gap-x-10 gap-y-[18px] ${SHADOW}`}>
            <div className="text-left">
              <p className="flex items-center gap-2.5 text-[17px] font-semibold">
                <Mark size={26} />
                Ignita
              </p>
              <p className="mt-2 text-[12.5px] text-mist/65">Ignita. Powered by Claude.</p>
              <p className="mt-2 text-[15px] text-mist/85">
                Support: <SupportLink className="font-semibold text-mist hover:text-white" />
              </p>
              <a href="https://www.launchpact.io/startups?utm_source=badge&utm_medium=embed&utm_campaign=directory-badge" target="_blank" rel="noopener noreferrer" className="mt-4 inline-block">
                <img src="https://www.launchpact.io/badge-listed.png" alt="Listed on LaunchPact" width="180" height="60" />
              </a>
            </div>
            <nav aria-label="Footer" className="flex flex-wrap gap-x-[26px] gap-y-2.5 text-[12px] tracking-[0.2em] uppercase">
              <a href="#invite" className="text-mist/80 hover:text-white">
                Invite
              </a>
              <Link href="/pricing" className="text-mist/80 hover:text-white">
                Pricing
              </Link>
              <Link href="/terms" className="text-mist/80 hover:text-white">
                Terms
              </Link>
              <Link href="/privacy" className="text-mist/80 hover:text-white">
                Privacy
              </Link>
              {session ? null : (
                <Link href="/login" className="text-mist/80 hover:text-white">
                  Sign in
                </Link>
              )}
            </nav>
          </footer>
        </section>
      </main>
    </div>
  );
}

function rank(id: string): number {
  const i = FIRST_TOOLS.indexOf(id);
  return i === -1 ? FIRST_TOOLS.length + INTEGRATION_IDS.indexOf(id as (typeof INTEGRATION_IDS)[number]) : i;
}

function Arrow() {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/** The approval queue, as it looks in the app. Decoration only. */
function QueuePreview() {
  const card = "rounded-[10px] border border-rule bg-white p-3.5";
  return (
    <div aria-hidden="true" className="reveal relative mx-auto mt-14 max-w-[940px]">
      <div className="rounded-2xl border border-white/12 bg-white/6 p-2.5 shadow-[0_80px_140px_-40px_rgb(0_0_0/0.9),0_0_140px_-30px_rgb(110_90_230/0.45)]">
        <div className="overflow-hidden rounded-[10px] bg-panel text-ink">
          <div className="flex h-10 items-center gap-2 border-b border-rule bg-[#e7e9e4] px-3.5">
            <span className="size-[11px] rounded-full bg-[#e0605a]" />
            <span className="size-[11px] rounded-full bg-[#e3b23c]" />
            <span className="size-[11px] rounded-full bg-[#5bb974]" />
            <span className="ml-3 flex h-[25px] max-w-[320px] flex-1 items-center rounded-[7px] border border-rule bg-white px-2.5 text-[12.5px] text-slate">ignita.dev/app</span>
          </div>
          <div className="flex min-h-[440px]">
            <div className="hidden w-44 flex-none border-r border-rule bg-paper px-3 py-4 text-[13px] sm:block">
              <p className="flex items-center gap-2 px-1.5 pb-4 text-[14px] font-bold">
                <Mark size={20} />
                Ignita
              </p>
              <p className="flex items-center justify-between rounded-[7px] bg-ink px-2.5 py-2 font-semibold text-white">
                Queue <span className="rounded-full bg-dawn px-[7px] py-px text-[11px] font-bold text-ink">3</span>
              </p>
              {["Inbox", "Ask Claude", "Launches", "Outreach list", "Post images", "Tools"].map((item) => (
                <p key={item} className="px-2.5 py-2 text-slate">
                  {item}
                </p>
              ))}
            </div>
            <div className="relative min-w-0 flex-1 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <p className="text-[21px] font-bold tracking-tight">Queue</p>
                <p className="flex items-center gap-2 rounded-full bg-[#e3eee7] px-[11px] py-[5px] text-[12px] font-semibold text-go">
                  <span className="relative flex size-[7px]">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-go opacity-70" />
                    <span className="relative inline-flex size-[7px] rounded-full bg-go" />
                  </span>
                  Agent is on. Last run just now
                </p>
              </div>
              <p className="mt-1 mb-4 text-[12.5px] text-slate">Nothing goes out until you approve it.</p>
              <div className={`card-in ${card}`}>
                <p className="flex items-center gap-2 text-[12px] text-slate">
                  <span className="size-2 rounded-[2px] bg-ink" />
                  <b className="text-ink">X post</b>
                  Week 2: customer result
                  <span className="ml-auto">Tue 9:00 AM</span>
                </p>
                <p className="mt-2.5 text-[14px] leading-normal">Most revenue reports tell you what moved. Ledgerline tells you why, in plain English. Try it free at ledgerline.app</p>
                <div className="mt-3 flex gap-2 text-[13px]">
                  <span className="glow-go inline-flex h-8 items-center rounded-[7px] bg-go px-[15px] font-bold text-white">Approve</span>
                  <span className="inline-flex h-8 items-center rounded-[7px] border border-rule px-[13px] font-semibold">Edit</span>
                  <span className="inline-flex h-8 items-center px-2 text-slate">Skip</span>
                </div>
              </div>
              <div className={`card-in mt-2.5 [animation-delay:0.5s] ${card}`}>
                <p className="flex items-center gap-2 text-[12px] text-slate">
                  <span className="size-2 rounded-[2px] bg-[#c2473c]" />
                  <b className="text-ink">Gmail</b>
                  Outreach to Mia Chen
                  <span className="ml-auto">Wed 10:00 AM</span>
                </p>
                <p className="mt-2 text-[13.5px] leading-normal text-[#39424d]">
                  Hi Mia, saw your post about month end reports taking two days. We built Ledgerline to explain revenue swings in plain English, and I would
                  love your take on it.
                </p>
              </div>
              <div className={`card-in mt-2.5 [animation-delay:1s] ${card}`}>
                <p className="flex items-center gap-2 text-[12px] text-slate">
                  <span className="size-2 rounded-[2px] bg-[#e0662f]" />
                  <b className="text-ink">Reddit reply</b>
                  r/SaaS
                  <span className="ml-auto">Thu 6:00 PM</span>
                </p>
                <p className="mt-2 text-[13.5px] leading-normal text-[#39424d]">
                  Good question. When revenue swings like that, check expansion and churn separately first. Here is the order we look at it in.
                </p>
              </div>
              <p className="card-in absolute right-5 bottom-[18px] flex items-center gap-2 rounded-[9px] bg-ink px-3.5 py-2.5 text-[13px] font-semibold text-white shadow-[0_14px_30px_-10px_rgb(20_27_36/0.55)] [animation-delay:2.2s]">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--color-dawn)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                Posted to X at 9:00 AM
              </p>
            </div>
          </div>
        </div>
      </div>
      <div className="bob absolute top-[110px] -right-10 hidden w-[250px] items-start gap-2.5 rounded-2xl bg-panel/95 px-3.5 py-3 text-ink shadow-[0_30px_60px_-20px_rgb(0_0_0/0.8)] md:flex">
        <Mark size={34} />
        <div>
          <p className="flex justify-between gap-2 text-[11.5px] text-slate">
            <b className="tracking-[0.04em] text-ink">IGNITA</b>now
          </p>
          <p className="mt-0.5 text-[13.5px] leading-[1.35] font-semibold">3 new drafts wait for your OK.</p>
        </div>
      </div>
    </div>
  );
}
