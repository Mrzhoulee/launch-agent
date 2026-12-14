import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { CATALOG, CATEGORY_ORDER, type Category } from "@/lib/integrations/catalog";
import { INTEGRATION_IDS } from "@/lib/types";
import { Mark } from "@/components/mark";
import { toolColorByCategory } from "@/components/tool-colors";

export const dynamic = "force-dynamic";

const STEPS = [
  { title: "Tell Claude about your product", body: "Launching soon or already live, a sentence and your link are enough. Claude picks the right tools and asks only for what it cannot work out." },
  { title: "Claude builds the plan", body: "A launch plan built around your date, or a four week growth push that plans the next four when it ends. Every post, email, reply and listing, day by day." },
  { title: "It drafts ahead, every hour, in the cloud", body: "Claude writes what is coming up, one personal email per contact, sized designs and clip scripts. Your laptop can stay closed." },
  { title: "You approve. It goes out on time.", body: "Approve, edit or skip from your phone. Approved work goes out at its time, and your team gets a ping when drafts wait." },
];

const HANDLES: Array<{ title: string; items: string[] }> = [
  { title: "Planning", items: ["Claude reads your product page and plans every day", "Launch plans, and growth pushes that keep a live product moving", "Prep kit: positioning, key messages, FAQ and who to contact"] },
  { title: "Posting and outreach", items: ["Posts for X, Instagram, Facebook, Threads, TikTok and Bluesky", "A personal email for every contact", "Customer messages answered from your inbox"] },
  { title: "Creative", items: ["Canva designs at the right size for each post", "CapCut scripts with a caption file for every clip", "Photo studio that brands one photo for every channel"] },
  { title: "Results", items: ["Tracked links with UTM tags on every draft", "Goal tracker synced from Stripe or Plausible", "A report by tool, ready for your team"] },
];

const CONTROL = [
  "Nothing goes out without your OK, unless you tell a tool to send on its own.",
  "Quiet hours, a pause switch, and a do not contact list Claude always respects.",
  "Every key encrypted. Every approval logged with who made it.",
  "Claude only says what you told it. Unknowns become a [placeholder] you fill in.",
];

export default async function Home() {
  const session = await getSession();
  const byCategory = new Map<Category, string[]>();
  for (const id of INTEGRATION_IDS) {
    const meta = CATALOG[id];
    byCategory.set(meta.category, [...(byCategory.get(meta.category) ?? []), meta.name]);
  }

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-[1180px] items-center justify-between px-5 py-5">
        <Link href="/" className="flex items-center gap-2.5 text-[16px] font-semibold tracking-tight">
          <Mark size={24} />
          Ignita
        </Link>
        <nav className="flex items-center gap-2">
          <Link href="/pricing" className="btn btn-text">
            Pricing
          </Link>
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

      <main>
        <section className="mx-auto grid max-w-[1180px] gap-12 px-5 pt-12 pb-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:pt-20">
          <div>
            <h1 className="max-w-[14ch] text-[44px] leading-[1.02] font-semibold tracking-[-0.025em] sm:text-[64px]">Claude does your distribution for you.</h1>
            <p className="mt-6 max-w-[52ch] text-[18px] leading-relaxed text-slate">
              Launching soon or already live, connect your tools and Claude keeps your product in front of the people who need it: posts,
              outreach, replies and listings, week after week. It runs in the cloud with your laptop closed. You just approve.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={session ? "/app" : "/signup"} className="btn btn-ink px-5 py-3 text-[16px]">
                {session ? "Open your queue" : "Create your workspace"}
              </Link>
              <a href="#how" className="btn btn-quiet px-5 py-3 text-[16px]">
                See how it works
              </a>
            </div>
            <p className="mt-4 text-[14px] text-slate">
              Free to start, no card needed.{" "}
              <Link href="/pricing" className="font-medium text-ink underline underline-offset-4">
                See pricing
              </Link>
            </p>
          </div>

          <StatusCard />
        </section>

        <section id="how" className="border-t border-rule bg-panel">
          <div className="mx-auto max-w-[1180px] px-5 py-20">
            <h2 className="max-w-[20ch] text-[34px] leading-tight font-semibold tracking-tight">How Claude runs your distribution</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="num block text-[15px] font-semibold text-slate">Step {i + 1}</span>
                  <h3 className="mt-2 text-[19px] leading-snug font-semibold">{s.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-slate">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-[1180px] px-5 py-20">
          <h2 className="max-w-[24ch] text-[34px] leading-tight font-semibold tracking-tight">Everything distribution needs, handled</h2>
          <div className="mt-12 grid gap-x-12 gap-y-10 md:grid-cols-2">
            {HANDLES.map((h) => (
              <div key={h.title} className="border-t border-ink pt-4">
                <h3 className="text-[19px] font-semibold">{h.title}</h3>
                <ul className="mt-3 space-y-2">
                  {h.items.map((item) => (
                    <li key={item} className="text-[16px] leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-10 max-w-[60ch] text-[16px] leading-relaxed text-slate">
            Already live? A growth push keeps your product in front of people four weeks at a time. Launching? Five launch types come with
            their own playbooks: product launches, feature releases, events, app releases and funding news. Or open Ask Claude and say what
            changed. It moves dates, adds tasks and ticks off the checklist for you.
          </p>
        </section>

        <section className="bg-night text-white">
          <div className="mx-auto max-w-[1180px] px-5 py-20">
            <h2 className="max-w-[22ch] text-[34px] leading-tight font-semibold tracking-tight">Works with the {INTEGRATION_IDS.length} tools you already use</h2>
            <dl className="mt-10 grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
              {CATEGORY_ORDER.filter((c) => byCategory.has(c)).map((c) => (
                <div key={c}>
                  <dt className="flex items-center gap-2 text-[14px] font-semibold text-dawn">
                    <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: toolColorByCategory(c) }} />
                    {c}
                  </dt>
                  <dd className="mt-1 text-[16px] leading-relaxed text-white/85">{byCategory.get(c)!.join(", ")}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto grid max-w-[1180px] gap-12 px-5 py-20 lg:grid-cols-2">
          <h2 className="max-w-[16ch] text-[34px] leading-tight font-semibold tracking-tight">You stay in control of what goes out</h2>
          <ul className="space-y-5">
            {CONTROL.map((c) => (
              <li key={c} className="border-t border-rule pt-4 text-[17px] leading-relaxed">
                {c}
              </li>
            ))}
          </ul>
        </section>

        <section className="border-t border-rule">
          <div className="mx-auto flex max-w-[1180px] flex-col items-start gap-6 px-5 py-20 md:flex-row md:items-center md:justify-between">
            <h2 className="max-w-[20ch] text-[34px] leading-tight font-semibold tracking-tight">Your distribution can start running today.</h2>
            <Link href={session ? "/app" : "/signup"} className="btn btn-ink px-5 py-3 text-[16px]">
              {session ? "Open your queue" : "Create your workspace"}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-5 py-8 text-[14px] text-slate">
          <span className="flex items-center gap-2">
            <Mark size={18} />
            Ignita. Powered by Claude.
          </span>
          <span className="flex flex-wrap gap-4">
            <span>Runs your launches and distribution while you are away.</span>
            <Link href="/pricing" className="underline underline-offset-4 hover:text-ink">
              Pricing
            </Link>
            <Link href="/terms" className="underline underline-offset-4 hover:text-ink">
              Terms
            </Link>
            <Link href="/privacy" className="underline underline-offset-4 hover:text-ink">
              Privacy
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

/** The one idea in a glance: your computer is off, your distribution is not. */
function StatusCard() {
  return (
    <div className="relative overflow-hidden rounded-[18px] bg-night p-6 text-white shadow-[0_30px_60px_-30px_rgb(28_36_64/0.6)] sm:p-8">
      <svg aria-hidden="true" className="pointer-events-none absolute right-0 bottom-0 h-[55%]" viewBox="0 0 280 170" preserveAspectRatio="xMaxYMax meet">
        <g fill="none" stroke="var(--color-dawn)" strokeWidth="1.5">
          <path d="M44 170a96 96 0 0 1 192 0" opacity="0.14" />
          <path d="M74 170a66 66 0 0 1 132 0" opacity="0.28" />
          <path d="M100 170a40 40 0 0 1 80 0" opacity="0.5" />
        </g>
        <path d="M118 170a22 22 0 0 1 44 0Z" fill="var(--color-dawn)" />
      </svg>
      <div className="relative">
        <dl className="space-y-3 text-[17px]">
          <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
            <dt className="text-white/70">Your laptop</dt>
            <dd className="flex items-center gap-2 font-semibold">
              <span aria-hidden="true" className="size-2 rounded-full bg-white/35" />
              Closed
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-white/70">Your distribution</dt>
            <dd className="flex items-center gap-2 font-semibold text-dawn">
              <span aria-hidden="true" className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-dawn opacity-60 motion-reduce:hidden" />
                <span className="relative inline-flex size-2 rounded-full bg-dawn" />
              </span>
              Running
            </dd>
          </div>
        </dl>

        <p className="mt-8 text-[14px] text-white/60">Claude, 12 minutes ago</p>
        <p className="mt-1 max-w-[26ch] text-[24px] leading-snug font-semibold tracking-tight">Drafted 18 posts and emails for this week. 6 need your OK.</p>

        <div className="mt-6 rounded-[10px] bg-white p-4 text-ink">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: "var(--color-cat-social)" }} />
            Product Hunt
            <span className="ml-auto font-normal text-slate">Tomorrow 7:00 AM</span>
          </p>
          <p className="mt-2 text-[15px] font-semibold">Ledgerline</p>
          <p className="text-[14px] text-slate">Why revenue moved, in plain English</p>
          <div className="mt-3 flex gap-2">
            <span className="btn btn-go px-3 py-1.5 text-[13px]">Approve</span>
            <span className="btn btn-quiet px-3 py-1.5 text-[13px]">Edit</span>
          </div>
        </div>
      </div>
    </div>
  );
}
