import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { RUN_INTERVAL_MINUTES } from "@/lib/agent/runner";
import { requireWorkspace } from "@/lib/auth/session";
import { runs } from "@/lib/db/schema";
import { formatHour, formatWhen, timeAgo } from "@/lib/time";
import { RunButton } from "@/components/queue";
import { PauseToggle } from "@/components/workspace-switcher";

export const metadata: Metadata = { title: "Agent" };
export const dynamic = "force-dynamic";

export default async function AgentPage() {
  const { db, workspace } = await requireWorkspace();
  const now = new Date();
  const history = await db.select().from(runs).where(eq(runs.workspaceId, workspace.id)).orderBy(desc(runs.startedAt)).limit(40);
  const last = history[0];
  const healthy = last && now.getTime() - last.startedAt.getTime() <= 3 * RUN_INTERVAL_MINUTES * 60_000;

  return (
    <div className="max-w-[880px]">
      <Link href="/app" className="text-[14px] text-slate hover:text-ink">
        Queue
      </Link>
      <h1 className="mt-3 text-[30px] font-semibold tracking-tight">Agent</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">
        The agent lives in the cloud, not on your computer. Every hour it drafts what is coming up, sends what you approved,
        and tells your team when drafts are waiting. Close your laptop and it keeps going.
      </p>

      <dl className="mt-8 grid gap-6 border-y border-rule py-6 sm:grid-cols-4">
        <Stat label="Status" value={workspace.paused ? "Paused" : healthy ? "Running" : last ? "Waiting for scheduler" : "Not run yet"} tone={workspace.paused ? "stop" : healthy ? "go" : undefined} />
        <Stat label="Last run" value={last ? timeAgo(last.startedAt, now) : "Never"} />
        <Stat label="Drafts ahead" value={`${workspace.lookaheadHours} hours`} />
        <Stat
          label="Quiet hours"
          value={workspace.quietStart != null && workspace.quietEnd != null ? `${formatHour(workspace.quietStart)} to ${formatHour(workspace.quietEnd)}` : "Off"}
        />
      </dl>

      <div className="mt-6 flex flex-wrap items-start gap-3">
        <RunButton variant="quiet" />
        <PauseToggle paused={workspace.paused} />
        <Link href="/app/settings" className="btn btn-text">
          Change settings
        </Link>
      </div>

      <h2 className="mt-12 text-[20px] font-semibold tracking-tight">Run history</h2>
      {history.length === 0 ? (
        <p className="mt-3 text-[15px] text-slate">No runs yet.</p>
      ) : (
        <ol className="mt-4">
          {history.map((r) => (
            <li key={r.id} className="grid gap-1 border-t border-rule py-3 sm:grid-cols-[180px_minmax(0,1fr)]">
              <span className="num text-[14px] text-slate">
                {formatWhen(r.startedAt, workspace.timezone, now)}
                <span className="block text-[12px]">{r.trigger === "schedule" ? "Scheduled" : "Run by hand"}</span>
              </span>
              <span className="text-[15px]">{r.summary ?? "Still running"}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "go" | "stop" }) {
  return (
    <div>
      <dt className="text-[13px] text-slate">{label}</dt>
      <dd className={`mt-1 text-[17px] font-semibold ${tone === "go" ? "text-go" : tone === "stop" ? "text-stop" : ""}`}>{value}</dd>
    </div>
  );
}
