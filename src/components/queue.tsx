"use client";

import { useState, useTransition } from "react";
import {
  approveAction,
  approveAllAction,
  runNightShiftAction,
  sendNowAction,
  skipAction,
} from "@/app/actions";
import { formatDay } from "@/lib/time";
import type { ActionPayload, IntegrationId } from "@/lib/types";
import { ToolChip } from "./tool-chip";

export type QueueItemData = {
  id: string;
  integrationId: IntegrationId;
  payload: ActionPayload;
  when: string;
  taskTitle: string;
  limit?: number;
};

export function QueueItem({ item }: { item: QueueItemData }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ActionPayload>(item.payload);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const approve = (edited?: ActionPayload) =>
    start(async () => {
      setError(null);
      const res = await approveAction(item.id, edited);
      if (res.error) setError(res.error);
      else setEditing(false);
    });

  return (
    <li className="grid gap-x-8 gap-y-3 border-t border-rule py-5 md:grid-cols-[168px_minmax(0,1fr)]">
      <div className="flex items-baseline justify-between gap-3 md:block">
        <ToolChip id={item.integrationId} />
        <p className="num mt-1 text-[13px] text-slate">{item.when}</p>
      </div>

      <div className="min-w-0">
        <p className="mb-2 text-[13px] text-slate">{item.taskTitle}</p>
        {editing ? (
          <PayloadEditor value={draft} onChange={setDraft} limit={item.limit} />
        ) : (
          <PayloadView payload={item.payload} limit={item.limit} />
        )}

        {error ? (
          <p role="alert" className="mt-3 text-[14px] text-stop">
            {error}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {editing ? (
            <>
              <button type="button" className="btn btn-go" disabled={busy} onClick={() => approve(draft)}>
                {busy ? "Saving" : "Save and approve"}
              </button>
              <button
                type="button"
                className="btn btn-text"
                disabled={busy}
                onClick={() => {
                  setDraft(item.payload);
                  setEditing(false);
                  setError(null);
                }}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-go" disabled={busy} onClick={() => approve()}>
                {busy ? "Approving" : "Approve"}
              </button>
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setEditing(true)}>
                Edit
              </button>
              <button
                type="button"
                className="btn btn-text"
                disabled={busy}
                onClick={() => start(async () => skipAction(item.id))}
              >
                Skip
              </button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

function Count({ length, limit }: { length: number; limit?: number }) {
  if (!limit) return null;
  const over = length > limit;
  return (
    <span className={`num text-[12px] ${over ? "font-semibold text-stop" : "text-slate"}`}>
      {length} of {limit}
    </span>
  );
}

export function PayloadView({ payload, limit }: { payload: ActionPayload; limit?: number }) {
  const [open, setOpen] = useState(false);
  switch (payload.kind) {
    case "post":
    case "message":
      return (
        <div>
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{payload.text}</p>
          <div className="mt-1">
            <Count length={payload.text.length} limit={limit} />
          </div>
        </div>
      );
    case "email":
      return (
        <div className="rounded-md border border-rule bg-white px-4 py-3">
          <p className="text-[13px] text-slate">
            {payload.to ? `To ${payload.toName || payload.to} (${payload.to})` : "No recipient yet. This will be saved as a Gmail draft."}
          </p>
          <p className="mt-1 text-[15px] font-semibold">{payload.subject}</p>
          <p className={`mt-2 text-[15px] leading-relaxed whitespace-pre-wrap ${open ? "" : "line-clamp-5"}`}>{payload.body}</p>
          {payload.body.split("\n").length > 5 || payload.body.length > 400 ? (
            <button type="button" className="btn btn-text mt-1 -ml-1 px-1 py-0.5 text-[13px]" onClick={() => setOpen(!open)}>
              {open ? "Show less" : "Show all"}
            </button>
          ) : null}
        </div>
      );
    case "event":
      return (
        <div>
          <p className="text-[15px] font-semibold">{payload.title}</p>
          <p className="num mt-1 text-[14px] text-slate">
            {formatDay(payload.date)} at {payload.time} for {formatDuration(payload.durationMinutes)}
          </p>
          {payload.attendees.length ? (
            <p className="mt-1 text-[14px] text-slate">Invites {payload.attendees.join(", ")}</p>
          ) : (
            <p className="mt-1 text-[14px] text-slate">Internal, no invites</p>
          )}
          {payload.description ? <p className="mt-2 text-[15px] leading-relaxed">{payload.description}</p> : null}
        </div>
      );
    case "clip":
      return (
        <div className="space-y-2">
          <p className="text-[15px] font-semibold leading-snug">{payload.hook}</p>
          <ol className="list-decimal space-y-0.5 pl-5 text-[14px] text-ink/85">
            {payload.shots.map((shot, i) => (
              <li key={i}>{shot}</li>
            ))}
          </ol>
          <p className="text-[14px] leading-relaxed text-slate">
            Caption: <span className="text-ink">{payload.caption}</span>
          </p>
          <p className="num text-[13px] text-slate">About {payload.lengthSeconds} seconds</p>
        </div>
      );
  }
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} ${h === 1 ? "hour" : "hours"}`;
}

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-[13px] text-slate">
      {children}
    </label>
  );
}

function PayloadEditor({
  value,
  onChange,
  limit,
}: {
  value: ActionPayload;
  onChange: (next: ActionPayload) => void;
  limit?: number;
}) {
  const id = (name: string) => `edit-${name}`;
  switch (value.kind) {
    case "post":
    case "message":
      return (
        <div>
          <textarea
            id={id("text")}
            aria-label="Text"
            className="field min-h-36"
            value={value.text}
            onChange={(e) => onChange({ ...value, text: e.target.value })}
          />
          <Count length={value.text.length} limit={limit} />
        </div>
      );
    case "email":
      return (
        <div className="space-y-3">
          <p className="text-[13px] text-slate">{value.to ? `To ${value.toName || value.to} (${value.to})` : "No recipient. Saves as a Gmail draft."}</p>
          <div>
            <Label htmlFor={id("subject")}>Subject</Label>
            <input id={id("subject")} className="field" value={value.subject} onChange={(e) => onChange({ ...value, subject: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={id("body")}>Email</Label>
            <textarea id={id("body")} className="field min-h-56" value={value.body} onChange={(e) => onChange({ ...value, body: e.target.value })} />
          </div>
        </div>
      );
    case "event":
      return (
        <div className="space-y-3">
          <div>
            <Label htmlFor={id("title")}>Title</Label>
            <input id={id("title")} className="field" value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor={id("date")}>Date</Label>
              <input id={id("date")} type="date" className="field" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />
            </div>
            <div>
              <Label htmlFor={id("time")}>Time</Label>
              <input id={id("time")} type="time" className="field" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} />
            </div>
            <div>
              <Label htmlFor={id("duration")}>Minutes</Label>
              <input
                id={id("duration")}
                type="number"
                min={15}
                max={480}
                step={15}
                className="field"
                value={value.durationMinutes}
                onChange={(e) => onChange({ ...value, durationMinutes: Number(e.target.value) })}
              />
            </div>
          </div>
          <div>
            <Label htmlFor={id("description")}>Description</Label>
            <textarea id={id("description")} className="field min-h-24" value={value.description} onChange={(e) => onChange({ ...value, description: e.target.value })} />
          </div>
        </div>
      );
    case "clip":
      return (
        <div className="space-y-3">
          <div>
            <Label htmlFor={id("hook")}>Hook</Label>
            <input id={id("hook")} className="field" value={value.hook} onChange={(e) => onChange({ ...value, hook: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={id("shots")}>Shots, one per line</Label>
            <textarea
              id={id("shots")}
              className="field min-h-32"
              value={value.shots.join("\n")}
              onChange={(e) => onChange({ ...value, shots: e.target.value.split("\n") })}
            />
          </div>
          <div>
            <Label htmlFor={id("caption")}>Caption</Label>
            <textarea id={id("caption")} className="field min-h-24" value={value.caption} onChange={(e) => onChange({ ...value, caption: e.target.value })} />
            <Count length={value.caption.length} limit={limit} />
          </div>
        </div>
      );
  }
}

export function ApproveAllButton({ launchId, count }: { launchId: string; count: number }) {
  const [busy, start] = useTransition();
  return (
    <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => start(async () => approveAllAction(launchId))}>
      {busy ? "Approving" : `Approve all ${count}`}
    </button>
  );
}

export function SendNowButton({ actionId, label = "Send now" }: { actionId: string; label?: string }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        className="btn btn-quiet"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const res = await sendNowAction(actionId);
            setError(res.error ?? null);
          })
        }
      >
        {busy ? "Sending" : label}
      </button>
      {error ? <span className="max-w-64 text-right text-[13px] text-stop">{error}</span> : null}
    </span>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : "Copy text"}
    </button>
  );
}

export function RunButton({
  variant = "dawn",
  label = "Run the night shift now",
}: {
  variant?: "dawn" | "quiet";
  label?: string;
}) {
  const [busy, start] = useTransition();
  const [summary, setSummary] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const res = await runNightShiftAction();
            setSummary(res.summary);
          })
        }
        className={
          variant === "dawn"
            ? "btn bg-dawn text-night hover:bg-[#f6c57c] disabled:opacity-70"
            : "btn btn-quiet"
        }
      >
        {busy ? "Drafting everything due in the next two days" : label}
      </button>
      {summary && !busy ? (
        <p role="status" className={`text-[13px] ${variant === "dawn" ? "text-white/75" : "text-slate"}`}>
          {summary}
        </p>
      ) : null}
    </div>
  );
}
