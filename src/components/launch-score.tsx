"use client";

import { useState, useTransition } from "react";
import { scoreLaunchAction } from "@/app/actions/launch-score";

/** Asks what the founder already has, then has Claude score the launch. blocked says why it cannot be scored now. */
export function ScoreForm({ launchId, notes: saved, notesMax, blocked, again }: { launchId: string; notes: string; notesMax: number; blocked: string | null; again: boolean }) {
  const [notes, setNotes] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (blocked) return <p className="rounded-[10px] border border-rule bg-white px-5 py-4 text-[15px] leading-relaxed">{blocked}</p>;
  return (
    <form
      className="rounded-[10px] border border-rule bg-white px-5 py-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          try {
            const res = await scoreLaunchAction(launchId, notes);
            if (res.error) setError(res.error);
          } catch {
            setError("The score did not finish. Try again in a minute.");
          }
        });
      }}
    >
      <label htmlFor="score-notes" className="block text-[15px] font-semibold">
        What do you already have?
      </label>
      <p id="score-help" className="mt-1 text-[14px] leading-relaxed text-slate">
        Followers, an email list, users, reviews. Claude cannot see these, so leaving them out lowers your score.
      </p>
      <textarea
        id="score-notes"
        aria-describedby="score-help"
        className="field mt-3 min-h-20"
        rows={3}
        maxLength={notesMax}
        placeholder="Like: 1,200 followers on X, 300 emails, 5 paying customers and 2 reviews"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <button type="submit" className="btn btn-ink mt-3" disabled={pending}>
        {pending ? "Claude is scoring it" : again ? "Score it again" : "Score this launch"}
      </button>
      <p className="mt-2 text-[13px] text-slate">Uses one Claude action. Takes about a minute.</p>
      {error ? (
        <p className="mt-2 text-[14px] text-stop" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
