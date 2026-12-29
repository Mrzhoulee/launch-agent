"use client";

import { useState, useTransition } from "react";
import { reviewMessagesAction } from "@/app/actions/success";

/** Starts the review. blocked says what is missing when there is nothing to compare yet. */
export function ReviewButton({ blocked, again }: { blocked: string | null; again: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button
        type="button"
        className="btn btn-ink"
        disabled={pending || blocked !== null}
        onClick={() => {
          setError(null);
          start(async () => {
            const res = await reviewMessagesAction();
            if (res.error) setError(res.error);
          });
        }}
      >
        {pending ? "Claude is reading them" : again ? "Review again" : "Review my messages"}
      </button>
      <p className="mt-2 text-[13px] text-slate">{blocked ?? "Uses one Claude action. Takes about a minute."}</p>
      {error ? (
        <p className="mt-2 text-[14px] text-stop" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
