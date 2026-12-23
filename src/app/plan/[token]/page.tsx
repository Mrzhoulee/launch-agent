import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Mark } from "@/components/mark";
import { SupportLink } from "@/components/support-link";
import { ToolChip } from "@/components/tool-chip";
import { getDb } from "@/lib/db";
import { workspaces } from "@/lib/db/schema";
import { KIND_LABEL } from "@/lib/integrations/catalog";
import { GROWTH_DAYS, LAUNCH_TYPE_INFO } from "@/lib/launch-types";
import { isHttpUrl } from "@/lib/links";
import { inviteLink, referralCodeFor } from "@/lib/referrals";
import { loadSharedPlan, type SharedTask } from "@/lib/share";
import { addDays, formatDay } from "@/lib/time";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

const load = cache(async (token: string) => loadSharedPlan(await getDb(), token));

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const plan = await load((await params).token);
  if (!plan) return { title: "Plan", robots: { index: false } };
  const title = `${plan.name} plan`;
  const description = `${plan.tasks.length} steps, day by day. Goal: ${plan.goal}`;
  return { title, description, robots: { index: false }, openGraph: { title, description }, twitter: { card: "summary", title, description } };
}

export default async function SharedPlanPage({ params }: { params: Promise<{ token: string }> }) {
  const plan = await load((await params).token);
  if (!plan) notFound();
  const db = await getDb();
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, plan.workspaceId)).limit(1);
  const invite = workspace ? inviteLink(await referralCodeFor(db, workspace)) : "/signup";

  const days = new Map<string, SharedTask[]>();
  for (const t of plan.tasks) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  const site = isHttpUrl(plan.link) ? new URL(plan.link).hostname.replace(/^www\./, "") : null;

  return (
    <div className="mx-auto max-w-[820px] px-5 py-10 sm:py-12">
      <Link href="/" className="inline-flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
        <Mark />
        Ignita
      </Link>

      <main>
        <p className="mt-10 text-[14px] text-slate">{LAUNCH_TYPE_INFO[plan.type].label}</p>
        <h1 className="mt-1 text-[34px] leading-tight font-semibold tracking-tight text-balance">{plan.name}</h1>
        {plan.about ? <p className="mt-3 max-w-[66ch] text-[16px] leading-relaxed text-slate">{plan.about}</p> : null}
        <dl className="mt-6 grid gap-4 border-y border-rule py-5 sm:grid-cols-2">
          <div>
            <dt className="text-[13px] text-slate">Goal</dt>
            <dd className="mt-0.5 text-[17px] font-semibold">{plan.goal}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-slate">{plan.type === "growth" ? "Four weeks" : "Launch day"}</dt>
            <dd className="num mt-0.5 text-[17px] font-semibold">
              {plan.type === "growth" ? `${formatDay(plan.launchDate)} to ${formatDay(addDays(plan.launchDate, GROWTH_DAYS - 1))}` : formatDay(plan.launchDate)}
            </dd>
          </div>
        </dl>

        {plan.phases.length ? (
          <section aria-labelledby="phases" className="mt-10">
            <h2 id="phases" className="text-[22px] font-semibold tracking-tight">
              What happens when
            </h2>
            <ol className="mt-4 grid gap-3 sm:grid-cols-2">
              {plan.phases.map((p, i) => {
                const from = addDays(plan.launchDate, p.fromOffset);
                const to = addDays(plan.launchDate, p.toOffset);
                return (
                  <li key={i} className="rounded-[10px] border border-rule bg-white px-5 py-4">
                    <p className="num text-[13px] font-semibold text-slate">{from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`}</p>
                    <p className="mt-0.5 text-[17px] font-semibold">{p.title}</p>
                    <p className="mt-1 text-[15px] leading-relaxed">{p.summary}</p>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}

        {plan.gaps.length ? (
          <section aria-labelledby="gaps" className="mt-10 rounded-[10px] bg-dawn/15 px-5 py-4">
            <h2 id="gaps" className="text-[18px] font-semibold tracking-tight">
              Fix these first{site ? ` on ${site}` : ""}
            </h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed">
              {plan.gaps.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
          </section>
        ) : null}

        {plan.prep.length ? (
          <section aria-labelledby="prep" className="mt-10">
            <h2 id="prep" className="text-[22px] font-semibold tracking-tight">
              Get these ready
            </h2>
            <ul className="mt-2">
              {plan.prep.map((p) => (
                <li key={p.id} className="border-b border-rule py-3.5">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-[16px] font-semibold">{p.label}</p>
                    {p.due ? <p className="num flex-none text-[13px] text-slate">by {formatDay(p.due, { weekday: false })}</p> : null}
                  </div>
                  {p.why ? <p className="mt-1 max-w-[66ch] text-[15px] leading-relaxed text-slate">{p.why}</p> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="steps" className="mt-10">
          <h2 id="steps" className="text-[22px] font-semibold tracking-tight">
            Every step, day by day
          </h2>
          <p className="mt-1 text-[14px] text-slate">
            {plan.tasks.length} {plan.tasks.length === 1 ? "step" : "steps"}. Times are in {plan.timezone.replaceAll("_", " ")}. Anything in [brackets] is for the team to fill in.
          </p>
          {[...days.entries()].map(([day, items]) => (
            <div key={day} className="mt-7">
              <h3 className="num border-b border-ink pb-2 text-[16px] font-semibold">{formatDay(day)}</h3>
              <ul>
                {items.map((t) => (
                  <li key={t.id} className="grid gap-x-5 gap-y-1 border-b border-rule py-4 sm:grid-cols-[120px_minmax(0,1fr)]">
                    <div className="flex items-baseline gap-3 sm:flex-col sm:gap-1">
                      <span className="num text-[15px] font-semibold">{t.time}</span>
                      <ToolChip id={t.channel} />
                      <span className="text-[13px] text-slate">{KIND_LABEL[t.kind]}</span>
                    </div>
                    <div>
                      <p className="text-[16px] font-semibold">{t.title}</p>
                      {t.brief ? <p className="mt-1 max-w-[66ch] text-[15px] leading-relaxed whitespace-pre-line">{t.brief}</p> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section className="mt-12 rounded-[12px] bg-night px-6 py-6 text-white">
          <p className="text-[19px] font-semibold tracking-tight">This plan was made with Ignita.</p>
          <p className="mt-2 max-w-[56ch] text-[15px] leading-relaxed text-white/75">
            Paste your product link. Claude plans every day, writes each post, and nothing goes out until you approve it.
          </p>
          <a href={invite} className="btn mt-4 bg-dawn text-night hover:opacity-90">
            Make your own plan
          </a>
        </section>
      </main>

      <footer className="mt-8 text-[14px] text-slate">
        Questions? Email <SupportLink className="font-semibold text-ink" />
      </footer>
    </div>
  );
}
