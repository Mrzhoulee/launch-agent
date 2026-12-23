"use client";

import { useState, useTransition } from "react";
import { linkSlackAction } from "@/app/actions/slack";

/** Asks if the Slack account is theirs. The question goes away once they said yes. */
export function SlackLinkButton({ token, question, children }: { token: string; question: string; children: React.ReactNode }) {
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
    <div className="space-y-4">
      <p className="text-[16px] leading-relaxed">{question}</p>
      <p className="text-[15px] leading-relaxed text-mist/75">{children}</p>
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
