import { and, count, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { signOutAction } from "@/app/actions/accounts";
import { Mark } from "@/components/mark";
import { Nav } from "@/components/nav";
import { OutOfActions } from "@/components/out-of-actions";
import { PresencePing } from "@/components/presence-ping";
import { SupportLink } from "@/components/support-link";
import { PauseToggle, WorkspaceSwitcher } from "@/components/workspace-switcher";
import { XSignupEvent } from "@/components/x-signup-event";
import { workspacesFor } from "@/lib/accounts";
import { isOwner } from "@/lib/admin";
import { requireWorkspace } from "@/lib/auth/session";
import { foundingActive } from "@/lib/billing/founding";
import { hasStripe } from "@/lib/billing/stripe";
import { nextMonthStart, outOfFreeActions } from "@/lib/billing/usage";
import { claudeProblem, hasClaude, isDemoMode } from "@/lib/config";
import { actions, inboxMessages } from "@/lib/db/schema";
import { followUpsDue } from "@/lib/sales";

export const metadata: Metadata = { title: "Queue" };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { db, user, workspace, role } = await requireWorkspace();
  const [mine, [pending], [toAnswer], salesDue, outOfActions] = await Promise.all([
    workspacesFor(db, user.id),
    db.select({ n: count() }).from(actions).where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "pending"))),
    db
      .select({ n: count() })
      .from(inboxMessages)
      .where(and(eq(inboxMessages.workspaceId, workspace.id), inArray(inboxMessages.status, ["drafted", "needs_you", "failed"]))),
    followUpsDue(db, workspace.id),
    outOfFreeActions(db, workspace),
  ]);
  const demo = isDemoMode();
  const owner = isOwner(user.email);

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1280px] flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col items-start gap-3 border-b border-rule px-4 py-3 md:sticky md:top-0 md:h-dvh md:w-56 md:items-stretch md:overflow-y-auto md:border-r md:border-b-0 md:px-5 md:py-7">
        <Link href="/app" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
          <Mark />
          Ignita
        </Link>
        <Nav waiting={pending?.n ?? 0} inbox={toAnswer?.n ?? 0} sales={salesDue} admin={owner} />
        <div className="hidden md:mt-auto md:block md:pt-8">
          {!hasClaude() ? (
            <p className="mb-4 text-[13px] leading-snug text-slate">
              {claudeProblem()} Until then, Claude cannot plan launches, write drafts or answer messages.
            </p>
          ) : null}
          {demo ? <p className="mb-4 text-[13px] leading-snug text-slate">Demo mode: tools you have not connected are simulated.</p> : null}
          <p className="truncate text-[14px] font-semibold">{workspace.name}</p>
          <p className="truncate text-[13px] text-slate">{user.email}</p>
          <WorkspaceSwitcher current={workspace.id} options={mine.map((m) => ({ id: m.workspace.id, name: m.workspace.name }))} />
          <div className="mt-2 flex items-baseline gap-3">
            {owner ? (
              <Link href="/app/admin" className="btn btn-text -ml-1 px-1 py-0.5 text-[13px]">
                Admin
              </Link>
            ) : null}
            <form action={signOutAction}>
              <button type="submit" className="btn btn-text -ml-1 px-1 py-0.5 text-[13px]">
                Sign out
              </button>
            </form>
          </div>
          <p className="mt-3 text-[13px] leading-snug text-slate">
            Need help?
            <br />
            <SupportLink className="text-ink" />
          </p>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 pt-6 pb-24 md:px-12 md:pt-10">
        {workspace.paused ? (
          <div role="status" className="mb-8 flex flex-col gap-3 rounded-[10px] border border-stop/30 bg-stop/5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[15px] text-stop">The agent is paused. Nothing is drafted or sent until you resume it.</p>
            <PauseToggle paused compact />
          </div>
        ) : null}
        {outOfActions ? <OutOfActions isOwner={role === "owner"} canPay={hasStripe()} founding={foundingActive()} resets={nextMonthStart()} /> : null}
        {children}
      </main>
      <XSignupEvent />
      <PresencePing />
    </div>
  );
}

export const maxDuration = 300;
