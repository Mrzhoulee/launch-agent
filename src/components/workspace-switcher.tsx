"use client";

import { useTransition } from "react";
import { switchWorkspaceAction } from "@/app/actions/accounts";
import { setPausedAction } from "@/app/actions/workspace";

export function WorkspaceSwitcher({ current, options }: { current: string; options: Array<{ id: string; name: string }> }) {
  const [busy, start] = useTransition();
  if (options.length < 2) return null;
  return (
    <label className="mt-2 block">
      <span className="sr-only">Switch workspace</span>
      <select
        className="field py-1 text-[13px]"
        value={current}
        disabled={busy}
        onChange={(e) => start(async () => switchWorkspaceAction(e.target.value))}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PauseToggle({ paused, compact = false }: { paused: boolean; compact?: boolean }) {
  const [busy, start] = useTransition();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => start(async () => setPausedAction(!paused))}
      className={compact ? "btn btn-ink" : paused ? "btn btn-go" : "btn btn-quiet"}
    >
      {busy ? "Saving" : paused ? "Resume the agent" : "Pause all sending"}
    </button>
  );
}
