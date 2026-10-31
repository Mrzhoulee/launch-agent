"use client";

import { useState, useTransition } from "react";
import { replanAction, setLaunchStatusAction } from "@/app/actions";
import type { LaunchStatus } from "@/lib/types";

export function LaunchControls({ launchId, status }: { launchId: string; status: LaunchStatus }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-quiet"
          disabled={busy}
          onClick={() =>
            start(async () => {
              if (!window.confirm("Rebuild the plan? Tasks that are already drafted stay as they are.")) return;
              const res = await replanAction(launchId);
              setError(res.error ?? null);
            })
          }
        >
          {busy ? "Working" : "Rebuild plan"}
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          disabled={busy}
          onClick={() => start(async () => setLaunchStatusAction(launchId, status === "paused" ? "active" : "paused"))}
        >
          {status === "paused" ? "Resume" : "Pause"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[13px] text-stop">
          {error}
        </p>
      ) : null}
    </div>
  );
}
