"use client";

import { useState, useTransition } from "react";
import { checklistAction, publishToNotionAction, sendChecklistToLinearAction } from "@/app/actions/launches";
import type { ChecklistItem } from "@/lib/types";

/** The launch readiness checklist: what has to be true before launch day. */
export function Checklist({ launchId, items, linear, notion }: { launchId: string; items: ChecklistItem[]; linear: boolean; notion: boolean }) {
  const [busy, start] = useTransition();
  const [label, setLabel] = useState("");
  const [note, setNote] = useState<{ text: string; error?: boolean; url?: string } | null>(null);
  const done = items.filter((i) => i.done).length;

  const run = (fn: () => Promise<{ error?: string; message?: string }>, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.error) setNote({ text: res.error, error: true });
      else {
        if (res.message) setNote(/^https?:\/\//.test(res.message) ? { text: "Published to Notion.", url: res.message } : { text: res.message });
        after?.();
      }
    });

  return (
    <section aria-labelledby="ready-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="ready-heading" className="text-[20px] font-semibold tracking-tight">
          Ready to launch?
        </h2>
        <span className="num text-[14px] text-slate">
          {done} of {items.length}
        </span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-rule" aria-hidden="true">
        <div className="h-full bg-go transition-[width]" style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
      </div>

      <ul className="mt-4 space-y-1">
        {items.map((item) => (
          <li key={item.id} className="group flex items-start gap-3 py-1">
            <input
              id={`chk-${item.id}`}
              type="checkbox"
              checked={item.done}
              disabled={busy}
              onChange={(e) => run(() => checklistAction(launchId, { toggle: item.id, done: e.target.checked }))}
              className="mt-1 size-4 accent-[var(--color-go)]"
            />
            <label htmlFor={`chk-${item.id}`} className={`flex-1 text-[15px] leading-snug ${item.done ? "text-slate line-through" : ""}`}>
              {item.label}
              {item.done && item.doneBy ? <span className="ml-2 text-[12px] text-slate no-underline">by {item.doneBy}</span> : null}
            </label>
            <button
              type="button"
              aria-label={`Remove ${item.label}`}
              className="text-[13px] text-slate opacity-0 group-hover:opacity-100 focus:opacity-100"
              onClick={() => run(() => checklistAction(launchId, { remove: item.id }))}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (label.trim()) run(() => checklistAction(launchId, { add: label }), () => setLabel(""));
        }}
      >
        <label htmlFor="new-check" className="sr-only">
          Add an item
        </label>
        <input id="new-check" className="field" placeholder="Add something that must be true before launch" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button type="submit" className="btn btn-quiet" disabled={busy || !label.trim()}>
          Add
        </button>
      </form>

      {linear || notion ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {linear ? (
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => sendChecklistToLinearAction(launchId))}>
              Send open items to Linear
            </button>
          ) : null}
          {notion ? (
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => publishToNotionAction(launchId))}>
              Publish plan to Notion
            </button>
          ) : null}
        </div>
      ) : null}
      {note ? (
        <p role="status" className={`mt-3 text-[14px] ${note.error ? "text-stop" : "text-go"}`}>
          {note.text}{" "}
          {note.url ? (
            <a href={note.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
              Open it
            </a>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}
