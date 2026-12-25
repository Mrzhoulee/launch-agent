"use client";

import { useState, useTransition } from "react";
import { replanAction } from "@/app/actions/launches";

/** Shown on a launch with no plan because Claude could not finish it. */
export function PlanFailed({ launchId, reason }: { launchId: string; reason: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div role="alert" className="mt-6 rounded-[10px] border border-rule bg-white px-5 py-4">
      <p className="text-[16px] font-semibold">Your plan isn&apos;t ready</p>
      <p className="mt-1 text-[14px] text-stop">{error ?? reason}</p>
      <button
        type="button"
        className="btn btn-ink mt-3"
        disabled={busy}
        onClick={() =>
          start(async () => {
            setError((await replanAction(launchId)).error ?? null);
          })
        }
      >
        {busy ? "Claude is writing your plan. This takes a minute or two." : "Try again"}
      </button>
    </div>
  );
}
