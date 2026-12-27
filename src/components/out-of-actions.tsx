"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { startCheckoutAction } from "@/app/actions/billing";
import { FOUNDING, foundingPrice, usd } from "@/lib/billing/founding";
import { PLANS } from "@/lib/billing/plans";

const { starter } = PLANS;

/** Shown on every page once a Free workspace has no Claude actions left, with the way to keep going one click away. */
export function OutOfActions({ isOwner, canPay, founding, resets }: { isOwner: boolean; canPay: boolean; founding: boolean; resets: string }) {
  const pathname = usePathname();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // The Billing page already shows every plan with its own button.
  if (pathname === "/app/billing") return null;

  const price = usd(founding ? foundingPrice(starter.monthly) : starter.monthly);
  const upgrade = () =>
    start(async () => {
      setError(null);
      const res = await startCheckoutAction("starter", "month");
      if (res.error) setError(res.error);
      else if (res.url) window.location.href = res.url;
    });

  return (
    <section aria-label="Upgrade" className="mb-8 rounded-[10px] border border-dawn bg-dawn/15 px-5 py-4">
      <p className="text-[17px] font-semibold tracking-tight">You used all your free Claude actions</p>
      <p className="mt-1 max-w-[68ch] text-[15px] leading-relaxed">
        Claude can&apos;t write anything new for you until {resets}. Starter gives you {starter.claudeActions} actions a month
        {founding ? `, and code ${FOUNDING.code} makes it half price forever. It is applied for you.` : "."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
        {isOwner && canPay ? (
          <button type="button" className="btn btn-ink w-full sm:w-auto" disabled={busy} onClick={upgrade}>
            {busy ? "Opening checkout" : `Get Starter for ${price} a month`}
          </button>
        ) : null}
        {isOwner ? null : <p className="text-[14px] font-semibold">Ask a workspace owner to upgrade.</p>}
        <Link href="/app/billing" className="text-[14px] underline underline-offset-2">
          See all plans
        </Link>
        <Link href="/app/invite" className="text-[14px] underline underline-offset-2">
          Invite a friend for more free actions
        </Link>
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-[14px] text-stop">
          {error}
        </p>
      ) : null}
    </section>
  );
}
