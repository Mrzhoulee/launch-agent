import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth/session";
import { hasClaude } from "@/lib/config";
import { launches } from "@/lib/db/schema";
import { formatDay } from "@/lib/time";
import { PrepKitView } from "@/components/prep-kit";

export const metadata: Metadata = { title: "Prep kit" };
export const dynamic = "force-dynamic";

export default async function PrepKitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) notFound();

  return (
    <div className="max-w-[960px]">
      <Link href={`/app/launches/${launch.id}`} className="text-[14px] text-slate hover:text-ink">
        {launch.name}
      </Link>
      <h1 className="mt-3 text-[30px] font-semibold tracking-tight">Prep kit</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        The groundwork before anything goes out, for the launch on {formatDay(launch.launchDate)}: how you describe it, what every post repeats, answers
        to the questions people will ask, who to reach out to first, and the assets to have ready. Every post and email Claude drafts uses it.
      </p>
      <div className="mt-8">
        <PrepKitView key={launch.prepKit?.generatedAt ?? "none"} launchId={launch.id} kit={launch.prepKit ?? null} canClaude={hasClaude()} />
      </div>
    </div>
  );
}
