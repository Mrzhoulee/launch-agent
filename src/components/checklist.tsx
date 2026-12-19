"use client";

import { useOptimistic, useState, useTransition } from "react";
import { checklistAction, prepHelpAction, publishToNotionAction, sendChecklistToLinearAction } from "@/app/actions/launches";
import type { ChecklistItem, PrepArea } from "@/lib/types";

const AREA_LABEL: Record<PrepArea, string> = {
  product: "Product",
  tech: "Tech",
  finance: "Finance",
  team: "Team",
  legal: "Legal",
  support: "Support",
  marketing: "Marketing",
};

function shortDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y!, m! - 1, d!)));
}

/** Prep to do: the tech, finance, team and other work that has to be done before launch, with dates. */
export function Checklist({ launchId, items, linear, notion }: { launchId: string; items: ChecklistItem[]; linear: boolean; notion: boolean }) {
  const [busy, start] = useTransition();
  const [, startTick] = useTransition();
  const [label, setLabel] = useState("");
  const [note, setNote] = useState<{ text: string; error?: boolean; url?: string } | null>(null);
  // A box ticks the moment it is clicked. If saving fails it goes back and the note says why.
  const [shown, showTick] = useOptimistic(items, (list: ChecklistItem[], tick: { id: string; done: boolean }) =>
    list.map((i) => (i.id === tick.id ? { ...i, done: tick.done } : i)),
  );
  const done = shown.filter((i) => i.done).length;
  const sorted = [...shown].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? "9999").localeCompare(b.due ?? "9999"));

  const tick = (id: string, isDone: boolean) =>
    startTick(async () => {
      showTick({ id, done: isDone });
      try {
        const res = await checklistAction(launchId, { toggle: id, done: isDone });
        if (res.error) setNote({ text: res.error, error: true });
      } catch {
        setNote({ text: "That did not save. Reload the page and try again.", error: true });
      }
    });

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
          Prep to do
        </h2>
        <span className="num text-[14px] text-slate">
          {done} of {shown.length} done
        </span>
      </div>
      <p className="mt-1 max-w-[64ch] text-[14px] leading-relaxed text-slate">
        The work besides posts and emails: product, tech, finance, team, legal and support. Claude planned these with dates. Ask it for help on any of
        them.
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-rule" aria-hidden="true">
        <div className="h-full bg-go transition-[width]" style={{ width: `${shown.length ? (done / shown.length) * 100 : 0}%` }} />
      </div>

      <ul className="mt-4 divide-y divide-rule">
        {sorted.map((item) => (
          <PrepRow key={item.id} launchId={launchId} item={item} busy={busy} run={run} onTick={tick} />
        ))}
      </ul>

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (label.trim()) run(() => checklistAction(launchId, { add: label }), () => setLabel(""));
        }}
      >
        <label htmlFor="new-check" className="sr-only">
          Add a to-do
        </label>
        <input id="new-check" className="field" placeholder="Add something to get done before launch" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button type="submit" className="btn btn-quiet" disabled={busy || !label.trim()}>
          Add
        </button>
      </form>

      {linear || notion ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {linear ? (
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => sendChecklistToLinearAction(launchId))}>
              Send open to-dos to Linear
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

function PrepRow({
  launchId,
  item,
  busy,
  run,
  onTick,
}: {
  launchId: string;
  item: ChecklistItem;
  busy: boolean;
  run: (fn: () => Promise<{ error?: string; message?: string }>, after?: () => void) => void;
  onTick: (id: string, done: boolean) => void;
}) {
  const [moving, setMoving] = useState(false);
  const [date, setDate] = useState(item.due ?? "");
  const [helping, setHelping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const help = async () => {
    setHelping(true);
    setError(null);
    try {
      const res = await prepHelpAction(launchId, item.id);
      if (res.error) setError(res.error);
      else setOpen(true);
    } catch {
      setError("Claude could not finish that. Try again.");
    } finally {
      setHelping(false);
    }
  };

  const linkClass = "text-[13px] font-medium text-ink underline-offset-4 hover:underline disabled:opacity-50";

  return (
    <li className="group py-3">
      <div className="flex items-start gap-3">
        <input
          id={`chk-${item.id}`}
          type="checkbox"
          checked={item.done}
          onChange={(e) => onTick(item.id, e.target.checked)}
          className="mt-1 size-4 accent-[var(--color-go)]"
        />
        <div className="min-w-0 flex-1">
          <label htmlFor={`chk-${item.id}`} className={`text-[15px] leading-snug ${item.done ? "text-slate line-through" : "font-medium"}`}>
            {item.label}
          </label>
          <p className="num mt-0.5 text-[13px] text-slate">
            {[item.area ? AREA_LABEL[item.area] : null, item.due ? `by ${shortDay(item.due)}` : null, item.done && item.doneBy ? `done by ${item.doneBy}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {item.why && !item.done ? <p className="mt-0.5 text-[13px] leading-relaxed text-slate">{item.why}</p> : null}

          {!item.done ? (
            moving ? (
              <form
                className="mt-2 flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => checklistAction(launchId, { setDue: { id: item.id, date } }), () => setMoving(false));
                }}
              >
                <input type="date" className="field num w-auto" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Due date" required />
                <button type="submit" className="btn btn-ink px-3 py-1 text-[13px]" disabled={busy}>
                  Save date
                </button>
                <button type="button" className="btn btn-text text-[13px]" onClick={() => setMoving(false)}>
                  Cancel
                </button>
              </form>
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                <button type="button" className={linkClass} disabled={helping} onClick={help}>
                  {helping ? "Claude is working on it" : item.how ? "Ask Claude again" : "Help me do it"}
                </button>
                <button type="button" className={linkClass} onClick={() => setMoving(true)}>
                  {item.due ? "Change date" : "Set a date"}
                </button>
                <button
                  type="button"
                  className="text-[13px] text-slate underline-offset-4 hover:text-stop hover:underline"
                  onClick={() => run(() => checklistAction(launchId, { remove: item.id }))}
                >
                  Remove
                </button>
              </div>
            )
          ) : null}

          {item.how ? (
            <div className="mt-2">
              <button type="button" className={linkClass} onClick={() => setOpen(!open)} aria-expanded={open}>
                {open ? "Hide Claude's help" : "Show Claude's help"}
              </button>
              {open ? <p className="mt-2 rounded-md bg-white px-3 py-2 text-[14px] leading-relaxed whitespace-pre-line">{item.how}</p> : null}
            </div>
          ) : null}
          {error ? <p className="mt-1 text-[13px] text-stop">{error}</p> : null}
        </div>
      </div>
    </li>
  );
}
