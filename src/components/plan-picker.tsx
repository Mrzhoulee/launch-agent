"use client";

import { useState, useTransition } from "react";
import { openBillingPortalAction, startCheckoutAction } from "@/app/actions/billing";
import { EVERY_PLAN, limitText, PLAN_IDS, PLANS, toolsText, type PlanId } from "@/lib/billing/plans";

/** The four plans side by side, with a monthly or yearly switch and an upgrade button on each. */
export function PlanPicker({ current, isOwner, canPay, hasBilling }: { current: PlanId; isOwner: boolean; canPay: boolean; hasBilling: boolean }) {
  const [interval, setPeriod] = useState<"month" | "year">("month");
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [done, setDone] = useState<string | null>(null);
  const go = (fn: () => Promise<{ error?: string; url?: string; message?: string }>) =>
    start(async () => {
      setError(null);
      setDone(null);
      const res = await fn();
      if (res.error) setError(res.error);
      else if (res.url) window.location.href = res.url;
      else if (res.message) setDone(res.message);
    });

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Billing period" className="inline-flex rounded-md border border-rule bg-white p-0.5">
          {(["month", "year"] as const).map((i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={interval === i}
              onClick={() => setPeriod(i)}
              className={`rounded px-3 py-1.5 text-[14px] ${interval === i ? "bg-ink text-white" : "text-slate hover:text-ink"}`}
            >
              {i === "month" ? "Monthly" : "Yearly, 2 months free"}
            </button>
          ))}
        </div>
        {hasBilling && isOwner ? (
          <button type="button" className="btn btn-text" disabled={busy} onClick={() => go(openBillingPortalAction)}>
            Manage billing, invoices or cancel
          </button>
        ) : null}
      </div>

      <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PLAN_IDS.map((id) => {
          const plan = PLANS[id];
          const price = interval === "year" ? plan.yearly : plan.monthly;
          const isCurrent = id === current;
          return (
            <li key={id} className={`flex flex-col rounded-[10px] border bg-white px-5 py-5 ${isCurrent ? "border-ink" : "border-rule"}`}>
              <p className="text-[17px] font-semibold">{plan.name}</p>
              <p className="num mt-1 text-[28px] font-semibold tracking-tight">
                ${price}
                <span className="text-[14px] font-normal text-slate">{id === "free" ? "" : interval === "year" ? " a year" : " a month"}</span>
              </p>
              <p className="mt-1 text-[14px] leading-snug text-slate">{plan.blurb}</p>
              <ul className="num mt-4 space-y-1 text-[14px]">
                <li>{limitText(plan.launches)} {plan.launches === 1 ? "launch" : "launches"} at a time</li>
                <li>{limitText(plan.claudeActions)} Claude actions a month</li>
                <li>{toolsText(plan)}</li>
                <li>{limitText(plan.seats)} {plan.seats === 1 ? "person" : "people"}</li>
              </ul>
              <div className="mt-auto pt-5">
                {isCurrent ? (
                  <p className="text-[14px] font-semibold text-go">Your plan</p>
                ) : id === "free" ? (
                  <p className="text-[13px] text-slate">{hasBilling ? "Cancel your plan in Manage billing to move to Free." : ""}</p>
                ) : isOwner ? (
                  <button type="button" className="btn btn-ink w-full" disabled={busy || !canPay} onClick={() => go(() => startCheckoutAction(id, interval))}>
                    {busy ? "Opening checkout" : current === "free" ? `Get ${plan.name}` : `Switch to ${plan.name}`}
                  </button>
                ) : (
                  <p className="text-[13px] text-slate">Ask a workspace owner to change the plan.</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {error ? (
        <p role="alert" className="mt-4 text-[14px] text-stop">
          {error}
        </p>
      ) : null}
      {done ? (
        <p role="status" className="mt-4 text-[14px] text-go">
          {done}
        </p>
      ) : null}
      <p className="mt-5 text-[14px] text-slate">Every plan includes: {EVERY_PLAN.join(", ").toLowerCase()}.</p>
    </div>
  );
}
