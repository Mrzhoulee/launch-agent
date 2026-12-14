import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth/session";
import { foundingActive } from "@/lib/billing/founding";
import { limitText } from "@/lib/billing/plans";
import { hasStripe } from "@/lib/billing/stripe";
import { activeLaunchCount, claudeActionsUsed, planOf, seatCount } from "@/lib/billing/usage";
import { WELCOME_BONUS } from "@/lib/referrals";
import { PlanPicker } from "@/components/plan-picker";

export const metadata: Metadata = { title: "Billing" };
export const dynamic = "force-dynamic";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const { paid } = await searchParams;
  const { db, workspace, role } = await requireWorkspace();
  const plan = planOf(workspace);
  const [actionsUsed, launchesRunning, people] = await Promise.all([
    claudeActionsUsed(db, workspace.id),
    activeLaunchCount(db, workspace.id),
    seatCount(db, workspace.id),
  ]);
  const renews = workspace.planRenewsAt
    ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(workspace.planRenewsAt)
    : null;

  return (
    <div className="max-w-[1100px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Billing</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        You are on the <span className="font-semibold text-ink">{plan.name}</span> plan
        {workspace.planStatus === "comped"
          ? ", free for you as the owner"
          : renews && plan.id !== "free"
            ? workspace.planStatus === "canceling"
              ? `. It ends on ${renews}, then you move to Free`
              : `. It renews on ${renews}`
            : ""}
        . A Claude action is each time Claude writes, plans, rewrites, reads a page or answers a message for you. They reset on the 1st of every
        month.
      </p>
      {paid ? (
        <p role="status" className="mt-5 rounded-md border border-go/30 bg-go/5 px-4 py-3 text-[15px] text-go">
          Thank you. Your plan updates as soon as Stripe confirms the payment, usually within a minute.
        </p>
      ) : null}
      <div className="mt-5 flex flex-col gap-3 rounded-[10px] border border-rule bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[15px] leading-relaxed">
          <span className="font-semibold">{paid ? "Know another founder?" : "Get free months."}</span> Give a friend {WELCOME_BONUS} extra Claude actions.
          You get a free month when they pay.
          {workspace.bonusActions > 0 ? (
            <span className="text-slate"> You have {workspace.bonusActions} bonus Claude actions left.</span>
          ) : null}
          {workspace.freeMonthsPending > 0 ? (
            <span className="text-slate">
              {" "}
              {workspace.freeMonthsPending} free month{workspace.freeMonthsPending === 1 ? "" : "s"} start{workspace.freeMonthsPending === 1 ? "s" : ""} your next paid plan.
            </span>
          ) : null}
        </p>
        <Link href="/app/invite" className="btn btn-ink shrink-0">
          Invite founders
        </Link>
      </div>
      {workspace.planStatus === "past_due" ? (
        <p role="alert" className="mt-5 rounded-md border border-stop/30 bg-stop/5 px-4 py-3 text-[15px] text-stop">
          Your last payment did not go through. Update your card in Manage billing to keep your plan.
        </p>
      ) : null}

      <section aria-label="Usage this month" className="mt-8 grid gap-4 sm:grid-cols-3">
        <Meter label="Claude actions this month" used={actionsUsed} limit={plan.claudeActions} />
        <Meter label="Launches running" used={launchesRunning} limit={plan.launches} />
        <Meter label="People" used={people} limit={plan.seats} />
      </section>

      <section aria-labelledby="plans-heading" className="mt-12">
        <h2 id="plans-heading" className="text-[20px] font-semibold tracking-tight">
          Plans
        </h2>
        <div className="mt-4">
          <PlanPicker
            current={plan.id}
            isOwner={role === "owner"}
            canPay={hasStripe()}
            hasBilling={Boolean(workspace.stripeCustomerId && workspace.stripeSubscriptionId)}
            founding={foundingActive()}
          />
        </div>
        {!hasStripe() ? (
          <p className="mt-4 max-w-[68ch] text-[13px] text-slate">
            Payments are off on this server. Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET, and add a webhook in Stripe pointing to /api/stripe/webhook.
          </p>
        ) : null}
      </section>
    </div>
  );
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const share = limit ? Math.min(1, used / limit) : 0;
  const full = limit !== null && used >= limit;
  return (
    <div className="rounded-[10px] border border-rule bg-white px-5 py-4">
      <p className="text-[13px] font-semibold text-slate">{label}</p>
      <p className="num mt-1 text-[22px] font-semibold tracking-tight">
        {used.toLocaleString("en-US")}
        <span className="text-[14px] font-normal text-slate"> of {limitText(limit)}</span>
      </p>
      {limit !== null ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-rule" aria-hidden="true">
          <div className={`h-full ${full ? "bg-stop" : "bg-go"}`} style={{ width: `${share * 100}%` }} />
        </div>
      ) : null}
    </div>
  );
}
