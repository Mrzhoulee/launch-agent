"use client";

import { useState, useTransition } from "react";
import { joinWorkspaceAction } from "@/app/actions/accounts";

export function JoinButton({ token, label }: { token: string; label: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <button
        type="button"
        className="btn btn-ink w-full py-2.5"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const res = await joinWorkspaceAction(token);
            if (res?.error) setError(res.error);
          })
        }
      >
        {busy ? "Joining" : label}
      </button>
      {error ? <p className="text-[14px] text-stop">{error}</p> : null}
    </div>
  );
}
