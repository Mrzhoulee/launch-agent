import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listTeardowns } from "@/lib/agent/teardown";
import { requireWorkspace } from "@/lib/auth/session";
import { launches } from "@/lib/db/schema";
import { CATALOG } from "@/lib/integrations/catalog";
import { featureUnlocked, launchedFriends, unlockMessage } from "@/lib/referrals";
import { addDays, formatDay } from "@/lib/time";
import { TeardownCard, TeardownForm } from "@/components/teardown-panel";

export const metadata: Metadata = { title: "Competitor teardown" };
export const dynamic = "force-dynamic";

export default async function TeardownPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) notFound();
  const unlocked = featureUnlocked(workspace, "teardown", await launchedFriends(db, workspace.id));
  const rows = unlocked ? await listTeardowns(db, launch.id) : [];
  const when = (d: Date) =>
    new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: workspace.timezone }).format(d);

  return (
    <div className="max-w-[1000px]">
      <Link href={`/app/launches/${launch.id}`} className="text-[14px] text-slate hover:text-ink">
        {launch.name}
      </Link>
      <h1 className="mt-3 text-[30px] font-semibold tracking-tight">Competitor teardown</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">
        Paste a rival&apos;s launch. Claude shows what worked, what to borrow, what they missed, and tasks you can add to your plan in one click.
      </p>

      {!unlocked ? (
        <p className="mt-8 rounded-[10px] border border-rule bg-white px-5 py-4 text-[15px] leading-relaxed">
          {unlockMessage("teardown")}{" "}
          <Link href="/app/invite" className="font-medium underline underline-offset-4">
            Invite founders
          </Link>{" "}
          or{" "}
          <Link href="/app/billing" className="font-medium underline underline-offset-4">
            pick a plan
          </Link>
          .
        </p>
      ) : (
        <>
          <div className="mt-8">
            <TeardownForm launchId={launch.id} />
          </div>
          <div className="mt-8 grid gap-4">
            {rows.map((t) => (
              <TeardownCard
                key={t.id}
                launchId={launch.id}
                t={{
                  id: t.id,
                  url: t.url,
                  title: t.title,
                  when: when(t.createdAt),
                  summary: t.result.summary,
                  worked: t.result.worked,
                  borrow: t.result.borrow,
                  gaps: t.result.gaps,
                  ideas: t.result.ideas.map((i) => ({
                    title: i.title,
                    tool: CATALOG[i.channel]?.name ?? i.channel,
                    when: `${formatDay(addDays(launch.launchDate, i.day))} at ${i.time}`,
                    brief: i.brief,
                    added: Boolean(i.addedTaskId),
                  })),
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
