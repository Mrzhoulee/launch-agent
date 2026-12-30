import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { launchReport } from "@/lib/agent/report";
import { getDb } from "@/lib/db";
import { launches, workspaces } from "@/lib/db/schema";
import { CATALOG } from "@/lib/integrations/catalog";
import { inviteLink, referralCodeFor, WELCOME_BONUS } from "@/lib/referrals";
import { formatDay } from "@/lib/time";
import { Mark } from "@/components/mark";

export const dynamic = "force-dynamic";

const load = cache(async (token: string) => {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const db = await getDb();
  const [launch] = await db.select().from(launches).where(eq(launches.recapToken, token)).limit(1);
  if (!launch) return null;
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, launch.workspaceId)).limit(1);
  if (!workspace) return null;
  const report = await launchReport(db, launch);
  const code = await referralCodeFor(db, workspace);
  return { launch, workspace, report, invite: inviteLink(code) };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const data = await load((await params).token);
  if (!data) return { title: "Launch recap", robots: { index: false } };
  const { launch, report } = data;
  const title = `${launch.name} launch results`;
  const description = `${report.items.sent.toLocaleString("en-US")} posts and emails sent${report.clicks ? `, ${report.clicks.toLocaleString("en-US")} clicks` : ""}. Planned and run with Ignita.`;
  return { title, description, robots: { index: false }, openGraph: { title, description }, twitter: { card: "summary", title, description } };
}

export default async function RecapPage({ params }: { params: Promise<{ token: string }> }) {
  const data = await load((await params).token);
  if (!data) notFound();
  const { launch, workspace, report, invite } = data;
  const channels = report.channels.filter((c) => c.sent > 0).sort((a, b) => b.sent - a.sent || b.clicks - a.clicks);
  const about = launch.productBrief?.summary || launch.product;
  const goal = report.goal.target ? `${report.goal.total.toLocaleString("en-US")} of ${report.goal.target.toLocaleString("en-US")}` : report.goal.total ? report.goal.total.toLocaleString("en-US") : null;

  return (
    <div className="mx-auto max-w-[760px] px-5 py-12">
      <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
        <Mark />
        Ignita
      </Link>

      <p className="mt-10 text-[14px] text-slate">
        {workspace.name} · launched {formatDay(launch.launchDate)}
      </p>
      <h1 className="d3 mt-2 text-[clamp(34px,5vw,54px)] text-night">{launch.name} launch results</h1>
      {about ? <p className="mt-3 max-w-[62ch] text-[16px] leading-relaxed text-slate">{about.length > 280 ? `${about.slice(0, 277)}...` : about}</p> : null}

      <dl className="mt-8 grid grid-cols-2 gap-6 border-y border-rule py-6 sm:grid-cols-4">
        <Stat label="Posts and emails sent" value={report.items.sent.toLocaleString("en-US")} />
        <Stat label="Clicks" value={report.clicks.toLocaleString("en-US")} />
        <Stat label="Channels" value={String(channels.length)} />
        <Stat label={launch.goal ? `Goal: ${launch.goal}` : "Goal"} value={goal ?? "Not tracked"} />
      </dl>

      {channels.length ? (
        <section aria-labelledby="channels-heading" className="mt-8">
          <h2 id="channels-heading" className="text-[19px] font-semibold tracking-tight">
            Where it went out
          </h2>
          <table className="mt-3 w-full text-left text-[15px]">
            <thead>
              <tr className="border-b border-ink text-[13px] text-slate">
                <th className="py-2 font-medium">Channel</th>
                <th className="py-2 text-right font-medium">Sent</th>
                <th className="py-2 text-right font-medium">Clicks</th>
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <tr key={c.channel} className="border-b border-rule">
                  <td className="py-2.5">{CATALOG[c.channel].name}</td>
                  <td className="num py-2.5 text-right">{c.sent}</td>
                  <td className="num py-2.5 text-right font-semibold">{c.clicks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="mt-10 rounded-[12px] bg-night px-6 py-6 text-white">
        <p className="text-[19px] font-semibold tracking-tight">This launch was planned and run with Ignita.</p>
        <p className="mt-2 max-w-[56ch] text-[15px] leading-relaxed text-white/75">
          Paste your product link. Claude plans the launch day by day, drafts every post and email, and sends them when you approve.
        </p>
        <a href={invite} className="btn mt-4 bg-dawn text-center whitespace-normal text-night hover:opacity-90">
          Run your launch with Ignita: {WELCOME_BONUS} extra Claude actions
        </a>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[13px] text-slate">{label}</dt>
      <dd className="num mt-1 text-[24px] font-semibold tracking-tight">{value}</dd>
    </div>
  );
}
