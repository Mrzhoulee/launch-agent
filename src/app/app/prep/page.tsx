import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth/session";
import { launches } from "@/lib/db/schema";
import { formatDay, localDate, relativeDays } from "@/lib/time";

export const metadata: Metadata = { title: "Launch prep" };
export const dynamic = "force-dynamic";

export default async function PrepPage() {
  const { db, workspace } = await requireWorkspace();
  const today = localDate(new Date(), workspace.timezone);
  const rows = (await db.select().from(launches).where(eq(launches.workspaceId, workspace.id)).orderBy(desc(launches.launchDate))).filter((l) => l.status !== "done");

  return (
    <div className="max-w-[920px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Launch prep</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        Get each launch ready before the posts and emails start. For every launch Claude writes a prep kit: positioning, key messages, launch day
        answers, who to reach out to first, and the assets to make. The readiness checklist tracks what has to be true by launch morning.
      </p>

      {rows.length === 0 ? (
        <p className="mt-8 text-[15px]">
          No launches yet.{" "}
          <Link href="/app/launches/new" className="font-medium text-ink underline underline-offset-4">
            Create one
          </Link>{" "}
          to start preparing.
        </p>
      ) : (
        <ul className="mt-8 divide-y divide-rule rounded-[10px] border border-rule bg-white">
          {rows.map((l) => {
            const assets = l.prepKit?.assets ?? [];
            const assetsReady = assets.filter((a) => a.done).length;
            const checksDone = l.checklist.filter((c) => c.done).length;
            return (
              <li key={l.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[16px] font-semibold">{l.name}</p>
                  <p className="num text-[13px] text-slate">
                    {formatDay(l.launchDate)} {relativeDays(today, l.launchDate)}
                  </p>
                  <p className="num mt-1 text-[13px]">
                    {l.prepKit ? (
                      <span className="text-go">Kit written. {assetsReady} of {assets.length} assets ready.</span>
                    ) : (
                      <span className="text-stop">No prep kit yet.</span>
                    )}{" "}
                    <span className="text-slate">
                      Checklist {checksDone} of {l.checklist.length}.
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Link href={`/app/launches/${l.id}/prep`} className={`btn ${l.prepKit ? "btn-quiet" : "btn-ink"}`}>
                    {l.prepKit ? "Open prep kit" : "Write prep kit"}
                  </Link>
                  <Link href={`/app/launches/${l.id}#ready-heading`} className="btn btn-quiet">
                    Checklist
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
