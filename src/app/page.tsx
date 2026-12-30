import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { FOUNDING, foundingActive, foundingPrice, usd } from "@/lib/billing/founding";
import { PLANS } from "@/lib/billing/plans";
import { appUrl, hasCanvaOAuth, hasGoogleOAuth } from "@/lib/config";
import { CATALOG } from "@/lib/integrations/catalog";
import { FREE_MONTH_CAP, LAUNCH_BONUS, WELCOME_BONUS } from "@/lib/referrals";
import { liveTools } from "@/lib/integrations/live";
import { INTEGRATION_IDS } from "@/lib/types";
import { CopyPrompt } from "@/components/copy-prompt";
import { GoogleStart } from "@/components/google-start";
import { Faq } from "@/components/home/faq";
import { GlassBar } from "@/components/home/glass-bar";
import { GrowingSlip } from "@/components/home/growing-slip";
import { byJob } from "@/components/home/jobs";
import { madePosts } from "@/components/home/made";
import { MadeRow } from "@/components/home/made-row";
import { NightClock } from "@/components/home/night-clock";
import { PricingTable } from "@/components/home/pricing-table";
import { QueueDemo } from "@/components/home/queue-demo";
import { SLIP_PARTS } from "@/components/home/slip-parts";
import { ToolWall } from "@/components/home/tool-wall";
import { Mark } from "@/components/mark";
import { SupportLink } from "@/components/support-link";
import { RingScene } from "@/components/ring-scene";
import { ScanForm } from "@/components/scan-form";
import { SCAN_CHECK_INFO } from "@/lib/agent/scan-info";

export const dynamic = "force-dynamic";

/** One message from start to finish. Each step has its own pose of the coil. */
const STEPS = [
  {
    scene: "read",
    title: "You paste your link",
    body: "Claude reads the page and writes down what you sell, who it is for and your goal. You fix anything it got wrong.",
  },
  {
    scene: "find",
    title: "It finds people with the problem",
    body: "Press Find people for me and give it about two minutes. It searches public Facebook groups, Hacker News, Mastodon and up to seven more sites, like X, LinkedIn or TikTok, and keeps the ten best. You see their exact words. Anything over a year old is dropped.",
  },
  {
    scene: "write",
    title: "It writes the first message",
    body: "The message answers what that person said, in your voice, signed with your name.",
  },
  {
    scene: "approve",
    title: "You approve it",
    body: "Approve, edit or deny it on your laptop or your phone. In Slack, each draft comes with Approve and Deny buttons.",
  },
] as const;

/** What Ignita does without any tool of yours. */
const ON_ITS_OWN = [
  ["Finds people", "Searches public Facebook groups and up to nine more sites at a time, and keeps the ten people who need you most."],
  ["Finds creators", "Looks on YouTube, Instagram, X and TikTok for up to ten small creators your buyers follow, and writes the message that asks what they charge."],
  ["Studies a rival's launch", "Paste their launch page. You see what worked, what they missed and tasks to add to your plan. On paid plans."],
  ["Scores your launch", "Eight checks on how likely it is to reach its goal, each with one fix."],
  ["Changes the plan", "Tell it what changed. It moves dates, adds tasks and writes new drafts. It never approves or sends."],
  ["Sizes your photos", "One photo in, eight sizes out, from an Instagram post to an email header."],
  ["Runs launch day", "One screen with what went out, what is next and every comment that needs an answer, with replies drafted. On paid plans."],
  ["Shows what worked", "Counts replies and clicks for everything you sent, and says what to change next."],
] as const;

/** The order of the names under each job. Everything else follows in catalog order. */
const FIRST_TOOLS = ["x", "linkedin", "facebook", "threads", "pinterest", "bluesky", "mastodon", "buffer", "postiz", "product_hunt", "hacker_news", "reddit", "slack", "teams"];

export default async function Home() {
  const session = await getSession();
  const google = !session && hasGoogleOAuth();
  const live = liveTools();
  const jobs = byJob([...live].sort((a, b) => rank(a) - rank(b)).map((id) => ({ id, category: CATALOG[id].category, name: CATALOG[id].name, does: CATALOG[id].does })));
  const start = session ? "/app/billing" : "/signup";
  const offer = foundingActive();
  const faq: Array<[string, string]> = [
    ["Does it post without asking me?", "No. Every draft waits in your queue until you approve it. You can let a tool send on its own if you want, and quiet hours always apply."],
    ["My product is already live. Is this for me?", "Yes. Pick a growth push and Claude plans four weeks of posts, outreach and replies, then plans the next four when they end."],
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
    <Link href="/app" data-spark="" className="cta">
      Open your queue
    </Link>
  ) : google ? (
    <>
      <GoogleStart className="cta">Continue with Google</GoogleStart>
      <Link href="/signup" className="cta cta-quiet">
        Sign up with email
      </Link>
    </>
  ) : (
    <Link href="/signup" data-spark="" className="cta">
      Plan my launch free
    </Link>
  );

  return (
    <div className="site relative overflow-x-clip">
      <RingScene loops={live.length} />

      <header className="fixed inset-x-0 top-3 z-30 px-3 sm:top-4">
        <GlassBar className="mx-auto flex h-14 max-w-[1080px] items-center gap-7 rounded-full pr-1.5 pl-4 text-[15px] font-medium">
          <Link href="/" className="flex items-center gap-2.5 text-[17px] font-bold tracking-tight">
            <Mark size={28} />
            Ignita
          </Link>
          <nav aria-label="Main" className="flex flex-1 items-center justify-end gap-6 sm:justify-start">
            <a href="#scan" className="hidden sm:inline">
              Free scan
            </a>
            <a href="#pricing" className="hidden sm:inline">
              Pricing
            </a>
            <a href="#invite" className="hidden sm:inline">
              Invite
            </a>
            {session ? (
              <Link href="/app" className="cta tap ml-auto min-h-11 rounded-full px-5 text-[15px]">
                Open your queue
              </Link>
            ) : (
              <>
                <Link href="/login" className="sm:ml-auto">
                  Sign in
                </Link>
                <Link href="/signup" className="cta min-h-11 rounded-full px-5 text-[15px]">
                  Start free
                </Link>
              </>
            )}
          </nav>
        </GlassBar>
      </header>

      <main className="coil-behind">
        <div className="on-night">
          <section id="top" data-scene="hero" className="relative z-[1] flex min-h-svh flex-col justify-between pt-[clamp(104px,15vh,150px)] pb-[clamp(28px,5vh,56px)]">
            <h1 className="d1 shell">
              <span className="ignite">
                Find people <br className="sm:hidden" />
                who <br className="max-sm:hidden" />
                need your <br className="sm:hidden" />
                product.
              </span>
            </h1>
            <div data-coil className="my-[clamp(18px,3.4vh,40px)] h-[clamp(96px,calc(34vh-140px),200px)] w-full" />
            <div className="shell grid gap-x-16 gap-y-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] lg:items-end">
              <div>
                <p className="max-w-[50ch] text-[clamp(17px,1.35vw,19.5px)] leading-[1.5]">
                  Paste your link. Ignita finds people posting about the problem you solve, writes to each one, and makes your posts and Canva designs.
                  Nothing goes out until you approve it.
                </p>
                <div className="mt-7 flex flex-wrap gap-3 max-sm:flex-col">{ctas}</div>
                <p className="mt-4 text-[14.5px] text-muted">Your first launch plan is free. No card needed.</p>
              </div>
              <CopyPrompt origin={appUrl()} />
            </div>
          </section>

          <section id="scan" data-scene="scan" className="relative z-[1] scroll-mt-10 py-[clamp(80px,14vh,160px)]">
            <div className="shell">
              <div className="flex flex-col gap-x-10 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
                <div>
                  <h2 className="d2">Free product scan</h2>
                  <p className="mt-5 max-w-[50ch] text-[18px] leading-[1.5]">
                    Paste your link. Claude scores the page on six checks and gives you one fix for each. It takes about 30 seconds, with no sign up.
                  </p>
                  <div className="mt-8 max-w-[640px]">
                    <ScanForm />
                  </div>
                </div>
                <div data-coil className="order-first mb-4 h-[190px] lg:order-none lg:mb-0 lg:h-auto" />
              </div>
              <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-7 border-t border-line pt-6 md:grid-cols-3 lg:mt-16 lg:grid-cols-6">
                {Object.values(SCAN_CHECK_INFO).map((c) => (
                  <div key={c.label}>
                    <dt className="text-[16px] font-bold">{c.label}</dt>
                    <dd className="mt-1.5 text-[14.5px] leading-[1.45] text-muted">{c.question}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section aria-labelledby="how" className="relative z-[1] pt-[clamp(80px,14vh,160px)]">
            <div className="shell">
              <h2 id="how" className="d2 max-w-[11ch]">
                How one message gets sent
              </h2>
              <p className="mt-5 text-[18px] text-muted">An example, with a made up product.</p>
              <div className="lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-x-10">
                <ol className="lg:pb-[16vh]">
                  {STEPS.map((step, i) => {
                    const Part = SLIP_PARTS[i]!;
                    return (
                      <li key={step.scene} data-scene={step.scene} data-step={i + 1} data-coil-at="stage" className="flex flex-col justify-center py-10 lg:min-h-[84vh] lg:py-0 lg:pr-12">
                        <div className="flex items-center justify-between gap-6">
                          <h3 className="d3 text-[clamp(28px,2.9vw,42px)]">
                            <span className="text-dawn">{i + 1}</span> {step.title}
                          </h3>
                          <div data-coil className="size-[112px] flex-none sm:size-[150px] lg:hidden" />
                        </div>
                        <p className="mt-4 max-w-[42ch] text-[18px] leading-[1.52]">{step.body}</p>
                        <div aria-hidden="true" className="slip mt-6 max-w-[440px] lg:hidden">
                          <Part />
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <div className="hidden lg:block">
                  <div id="stage" className="sticky top-0 grid h-svh place-items-center">
                    <GrowingSlip />
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section data-scene="night" aria-labelledby="overnight" className="relative z-[1] h-[250vh]">
            <div className="sticky top-0 grid h-svh place-content-center px-5">
              <NightClock />
            </div>
          </section>
        </div>

        <div data-day="" className="on-day">
          <section data-scene="dawn" className="relative z-[1] pt-[calc(min(100vw,100svh)*0.4+56px)] text-center">
            <span data-coil="edge" className="absolute top-0 left-1/2" />
            <div className="shell">
              <h2 className="d2">Sent, with the laptop closed</h2>
              <p className="mx-auto mt-5 max-w-[56ch] text-[18px] leading-[1.52]">
                Ignita runs in the cloud every few minutes. It drafts ahead and sends approved work at its time. One switch in Settings pauses everything.
              </p>
            </div>
          </section>

          <section data-scene="make" className="relative z-[1] overflow-x-clip pt-[clamp(90px,15vh,170px)] pb-[clamp(20px,4vh,50px)]">
            <div className="shell">
              <h2 className="d2 max-w-[17ch]">It makes your posts and Canva designs</h2>
              <p className="mt-5 max-w-[64ch] text-[18px] leading-[1.52]">
                Claude plans posts every week for LinkedIn, Facebook, Instagram, TikTok, X, Threads, Pinterest, YouTube, Bluesky and Mastodon. It writes each
                one for the account it goes to and{" "}
                {hasCanvaOAuth()
                  ? "makes the picture in your own Canva, at the right size. Change anything you like there, and the two go out together."
                  : "makes the picture too, at the right size. Open the design in Canva and change anything you like."}
              </p>
            </div>
            <MadeRow posts={madePosts()} />
          </section>

          <section data-scene="queue" className="relative z-[1] py-[clamp(90px,15vh,170px)]">
            <div className="shell grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="flex flex-col">
                <h2 className="d2">One queue for the whole week</h2>
                <p className="mt-5 max-w-[42ch] text-[18px] leading-[1.52]">
                  Posts, listings, emails and replies wait here for you, one at a time or all at once. Claude writes a personal email for every contact, and
                  drafts replies from what it knows about your product. Try approving one.
                </p>
                <div data-coil className="mt-6 hidden min-h-[260px] flex-1 lg:block" />
              </div>
              <QueueDemo />
            </div>
          </section>

          <section data-scene="tools" className="relative z-[1] border-t border-line py-[clamp(90px,15vh,170px)]">
            <div className="shell">
              <h2 className="d2">It works with {live.length} tools</h2>
              <p className="mt-5 max-w-[60ch] text-[18px] leading-[1.52]">
                It uses your own accounts. Nothing goes out until you approve it, unless you let a tool send on its own. The ring has one loop for every tool.
              </p>
              <ToolWall groups={jobs} />
              <h3 className="d3 mt-[clamp(56px,9vh,96px)]">And with nothing connected</h3>
              <dl className="mt-6 grid gap-x-8 gap-y-7 border-t border-line pt-6 sm:grid-cols-2 lg:grid-cols-4">
                {ON_ITS_OWN.map(([what, how]) => (
                  <div key={what}>
                    <dt className="text-[17px] font-bold">{what}</dt>
                    <dd className="mt-1.5 max-w-[40ch] text-[15px] leading-[1.48] text-muted">{how}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section data-scene="plans" className="relative z-[1] border-t border-line py-[clamp(90px,15vh,170px)]">
            <div data-coil className="absolute top-[calc(clamp(90px,15vh,170px)-96px)] right-3 hidden size-[190px] lg:block" />
            <div className="shell">
              <h2 className="d2">Two kinds of plan</h2>
              <PlanLines />
            </div>
          </section>

          <section className="relative z-[1] border-t border-line py-[clamp(72px,11vh,120px)]">
            <figure className="shell grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
              <figcaption className="text-[16px] leading-[1.5]">
                <b className="block text-[18px] font-bold">Otto</b>
                <span className="text-muted">Founder of Ignita</span>
              </figcaption>
              <blockquote className="max-w-[34ch] text-[clamp(22px,2.2vw,30px)] leading-[1.36] font-medium tracking-[-0.012em]">
                Ignita is new. I ran its own Product Hunt launch through it on <span className="whitespace-nowrap">Dec 21</span> and will post the real
                numbers here, good or bad.
              </blockquote>
            </figure>
          </section>

          <section id="pricing" data-scene="pricing" className="relative z-[1] scroll-mt-4 border-t border-line py-[clamp(90px,15vh,170px)]">
            <div data-coil className="absolute top-14 right-0 hidden size-[300px] lg:block" />
            <div className="shell">
              {offer ? (
                <>
                  <h2 className="d2 max-w-[15ch]">Half price for as long as you stay</h2>
                  <p className="mt-5 max-w-[58ch] text-[18px] leading-[1.52]">
                    Subscribe by {FOUNDING.endsLabel} and code <b className="font-bold">{FOUNDING.code}</b> takes {FOUNDING.percentOff}% off any paid plan. It is
                    applied for you at checkout.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="d2 max-w-[15ch]">Start free, pay when you need more</h2>
                  <p className="mt-5 max-w-[58ch] text-[18px] leading-[1.52]">Pay yearly and get two months free.</p>
                </>
              )}
              <div className="mt-14">
                <PricingTable start={start} offer={offer} />
              </div>
              <p className="mt-10 max-w-[76ch] text-[15.5px] leading-[1.55] text-muted">
                One Claude action is each time Claude writes, plans, rewrites, reads a page or answers a message for you. Approving, editing and scheduling
                are free.{" "}
                <Link href="/pricing" className="link text-fg">
                  See every plan detail
                </Link>
              </p>
            </div>
          </section>

          <section id="invite" data-scene="invite" className="relative z-[1] scroll-mt-4 border-t border-line py-[clamp(90px,15vh,170px)]">
            <div data-coil className="absolute top-[calc(clamp(90px,15vh,170px)-60px)] right-3 hidden size-[clamp(150px,14vw,200px)] lg:block" />
            <div className="shell">
              <h2 className="d2 max-w-[13ch]">Invite a founder, get a free month</h2>
              <ol className="mt-12 grid gap-x-10 gap-y-8 md:grid-cols-3">
                {[
                  ["They sign up", `They start with ${WELCOME_BONUS} extra Claude actions.`],
                  ["They create their first launch", `You get ${LAUNCH_BONUS} extra Claude actions.`],
                  ["They pay", `You get one month free, for every friend who pays, up to ${FREE_MONTH_CAP} months.`],
                ].map(([when, what]) => (
                  <li key={when} className="border-t-2 border-fg pt-4">
                    <b className="block text-[18px] font-bold">{when}</b>
                    <span className="num mt-1.5 block max-w-[34ch] text-[16.5px] leading-[1.5] text-muted">{what}</span>
                  </li>
                ))}
              </ol>
              <Link href={session ? "/app/invite" : "/signup"} className="cta cta-dark mt-10">
                {session ? "Get my invite link" : "Sign up and get your link"}
              </Link>
            </div>
          </section>

          <section data-scene="faq" className="relative z-[1] border-t border-line py-[clamp(90px,15vh,170px)]">
            <div className="shell grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <h2 className="d2">Questions</h2>
              <Faq items={faq} />
            </div>
          </section>
        </div>

        <section data-scene="footer" className="on-night">
          <div className="relative z-[1] grid min-h-svh place-items-center px-5 py-28">
            <div data-coil className="absolute inset-0" />
            <div className="relative max-w-[640px] text-center">
              <h2 className="d2 text-[clamp(46px,6vw,92px)]">Start with your link</h2>
              <p className="mt-6 text-[18px] leading-[1.5]">Your first launch plan is free. No card needed.</p>
              <div className="mx-auto mt-8 flex max-w-[300px] flex-wrap justify-center gap-3 max-sm:flex-col sm:max-w-none">{ctas}</div>
            </div>
          </div>
        </section>
      </main>

      <footer className="on-night relative z-[1] border-t border-line">
        <div className="shell flex flex-wrap items-end justify-between gap-x-10 gap-y-8 pt-9 pb-11">
          <div>
            <p className="flex items-center gap-2.5 text-[17px] font-bold">
              <Mark size={26} />
              Ignita
            </p>
            <p className="mt-2 text-[15px] text-muted">AI distribution for founders. Powered by Claude.</p>
            <p className="mt-1 text-[15px]">
              Support: <SupportLink className="link font-semibold" />
            </p>
          </div>
          <a href="https://www.launchpact.io/startups?utm_source=badge&utm_medium=embed&utm_campaign=directory-badge" target="_blank" rel="noopener noreferrer">
            <img src="https://www.launchpact.io/badge-listed.png" alt="Listed on LaunchPact" width="180" height="60" />
          </a>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-7 gap-y-3 text-[15px] font-medium">
            <a href="#invite">Invite</a>
            <Link href="/pricing">Pricing</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            {session ? null : <Link href="/login">Sign in</Link>}
          </nav>
        </div>
      </footer>
    </div>
  );
}

function rank(id: string): number {
  const i = FIRST_TOOLS.indexOf(id);
  return i === -1 ? FIRST_TOOLS.length + INTEGRATION_IDS.indexOf(id as (typeof INTEGRATION_IDS)[number]) : i;
}

/** The two plans drawn on their own time: around a launch day, or four weeks that repeat. */
function PlanLines() {
  const row = "grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:items-center";
  return (
    <div className="mt-14 grid gap-y-16">
      <article className={row}>
        <div>
          <h3 className="d3">Launch plan</h3>
          <p className="mt-3 max-w-[38ch] text-[17px] leading-[1.52] text-muted">For a product with a launch day. Claude plans every day around it.</p>
        </div>
        <ol className="grid text-[15.5px] leading-[1.35] sm:grid-cols-[1.1fr_1.1fr_1.3fr_1.4fr]">
          <PlanStop label="Teasers" />
          <PlanStop label="Early access invites" />
          <PlanStop label="Launch day" note="Product Hunt, Hacker News, posts" sun />
          <PlanStop label="A week of follow up" last />
        </ol>
      </article>
      <article className={row}>
        <div>
          <h3 className="d3">Growth push</h3>
          <p className="mt-3 max-w-[38ch] text-[17px] leading-[1.52] text-muted">
            For a product that is already live. Four weeks of posts, outreach, community replies and listings.
          </p>
        </div>
        <ol className="grid text-[15.5px] leading-[1.35] sm:grid-cols-[1fr_1fr_1fr_1fr_1.2fr]">
          <PlanStop label="Week 1" />
          <PlanStop label="Week 2" />
          <PlanStop label="Week 3" />
          <PlanStop label="Week 4" />
          <PlanStop label="Claude plans the next four" next last />
        </ol>
      </article>
    </div>
  );
}

/** One stop on a plan's line. The line runs across the page, or down it on a phone. */
function PlanStop({ label, note, sun, last, next }: { label: string; note?: string; sun?: boolean; last?: boolean; next?: boolean }) {
  return (
    <li
      className={`relative min-h-14 pb-5 pl-9 max-sm:border-l-[3px] sm:min-h-0 sm:border-t-[3px] sm:pt-4 sm:pr-4 sm:pb-0 sm:pl-0 ${next ? "border-dashed border-line" : "border-fg"}`}
    >
      <span aria-hidden="true" className="absolute top-0 left-0 h-[3px] w-4 bg-fg sm:-top-[15px] sm:h-[15px] sm:w-[3px]" />
      {last && !next ? <span aria-hidden="true" className="absolute bottom-0 left-0 h-[3px] w-4 bg-fg sm:-top-[15px] sm:right-0 sm:bottom-auto sm:left-auto sm:h-[15px] sm:w-[3px]" /> : null}
      {sun ? (
        <span
          aria-hidden="true"
          className="absolute -top-[21px] left-0 h-[44px] w-[22px] rounded-r-full bg-dawn sm:-top-[29px] sm:h-[26px] sm:w-[52px] sm:rounded-t-full sm:rounded-b-none"
        />
      ) : null}
      <b className="block font-bold max-sm:-translate-y-[0.55em]">{label}</b>
      {note ? <span className="block text-muted max-sm:-translate-y-[0.55em]">{note}</span> : null}
    </li>
  );
}
