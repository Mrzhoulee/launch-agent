"use client";

import { useState, useTransition } from "react";
import { linkSlackAction } from "@/app/actions/slack";

export function SlackLinkButton({ token }: { token: string }) {
  const [busy, start] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (done) {
    return (
      <p role="status" className="text-[16px] leading-relaxed">
        Done. Go back to Slack and press the button again.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <button
        type="button"
        className="btn btn-ink w-full py-2.5"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const res = await linkSlackAction(token);
            if (res.error) setError(res.error);
            else setDone(true);
          })
        }
      >
        {busy ? "Linking" : "Yes, that is me"}
      </button>
      {error ? (
        <p role="alert" className="text-[14px] text-stop">
          {error}
        </p>
      ) : null}
    </div>
  );
}
