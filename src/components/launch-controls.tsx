"use client";

import { useState, useTransition } from "react";
import { duplicateLaunchAction, moveLaunchAction, replanAction, setLaunchStatusAction } from "@/app/actions/launches";
import type { LaunchStatus } from "@/lib/types";

export function LaunchControls({ launchId, status, launchDate, name, minDate }: { launchId: string; status: LaunchStatus; launchDate: string; name: string; minDate: string }) {
  const [busy, start] = useTransition();
  const [panel, setPanel] = useState<"none" | "move" | "copy">("none");
  const [date, setDate] = useState(launchDate);
  const [copyName, setCopyName] = useState(`${name} copy`);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const run = (fn: () => Promise<{ error?: string; message?: string } | void>) =>
    start(async () => {
      setError(null);
      setInfo(null);
      const res = await fn();
      if (res?.error) setError(res.error);
      else {
        if (res?.message) setInfo(res.message);
        setPanel("none");
      }
    });

  return (
    <div className="flex flex-col items-start gap-3 sm:items-end">
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setPanel(panel === "move" ? "none" : "move")}>
          Move date
        </button>
        <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setPanel(panel === "copy" ? "none" : "copy")}>
          Duplicate
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Rebuild the plan? Drafted tasks and tasks you added stay as they are.")) run(() => replanAction(launchId));
          }}
        >
          Rebuild plan
        </button>
        {status !== "done" ? (
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => setLaunchStatusAction(launchId, status === "paused" ? "active" : "paused"))}>
            {status === "paused" ? "Resume" : "Pause"}
          </button>
        ) : null}
        <button type="button" className="btn btn-text" disabled={busy} onClick={() => run(() => setLaunchStatusAction(launchId, status === "done" ? "active" : "done"))}>
          {status === "done" ? "Restore" : "Archive"}
        </button>
      </div>

      {panel === "move" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => moveLaunchAction(launchId, date));
          }}
        >
          <label className="text-[13px] text-slate">
            New launch date
            <input type="date" min={minDate} className="field num mt-1" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <button type="submit" className="btn btn-ink" disabled={busy}>
            {busy ? "Moving" : "Move launch and plan"}
          </button>
        </form>
      ) : null}

      {panel === "copy" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => duplicateLaunchAction(launchId, copyName, date));
          }}
        >
          <label className="text-[13px] text-slate">
            Name
            <input className="field mt-1" value={copyName} onChange={(e) => setCopyName(e.target.value)} required />
          </label>
          <label className="text-[13px] text-slate">
            Launch date
            <input type="date" min={minDate} className="field num mt-1" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <button type="submit" className="btn btn-ink" disabled={busy}>
            {busy ? "Copying" : "Create copy"}
          </button>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="text-[14px] text-stop">
          {error}
        </p>
      ) : null}
      {info ? (
        <p role="status" className="text-[14px] text-go">
          {info}
        </p>
      ) : null}
    </div>
  );
}
