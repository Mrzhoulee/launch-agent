"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { addTaskAction, doTaskNowAction, removeTasksAction, updateTaskAction } from "@/app/actions/launches";
import { splitWhy } from "@/lib/brief";
import { CATALOG, KIND_LABEL } from "@/lib/integrations/catalog";
import type { ActionKind, IntegrationId, TaskStatus } from "@/lib/types";
import { ToolChip } from "./tool-chip";

export type PlanTask = {
  id: string;
  dueDate: string;
  dueTime: string;
  channel: IntegrationId;
  kind: ActionKind;
  title: string;
  brief: string;
  status: TaskStatus;
  custom: boolean;
  statusLine: string;
};

/** One step in the plan. Until Claude writes it, it can be done now, moved, edited or removed. */
export function TaskRow({ launchId, task }: { launchId: string; task: PlanTask }) {
  const [mode, setMode] = useState<"view" | "time" | "edit">("view");
  const { brief, why } = splitWhy(task.brief);
  const [form, setForm] = useState({ date: task.dueDate, time: task.dueTime, title: task.title, brief: task.brief });
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [doing, setDoing] = useState(false);
  const editable = task.status === "planned";

  const save = (input: Partial<typeof form>) =>
    start(async () => {
      setError(null);
      const res = await updateTaskAction(launchId, task.id, input);
      if (res.error) setError(res.error);
      else setMode("view");
    });

  const doNow = () => {
    setDoing(true);
    start(async () => {
      setError(null);
      setNote(null);
      try {
        const res = await doTaskNowAction(launchId, task.id);
        if (res.error) setError(res.error);
        else setNote(res.message ?? "Written.");
      } catch {
        setError("Claude could not finish that. Try again.");
      } finally {
        setDoing(false);
      }
    });
  };

  const link = "text-[13px] font-medium text-ink underline-offset-4 hover:underline disabled:opacity-50";

  return (
    <li className={`grid gap-x-6 gap-y-1 border-b border-rule py-4 sm:grid-cols-[56px_150px_minmax(0,1fr)] ${task.status === "skipped" ? "opacity-50" : ""}`}>
      <span className="num text-[14px] text-slate">{task.dueTime}</span>
      <span>
        <ToolChip id={task.channel} />
        <span className="block text-[12px] text-slate">{KIND_LABEL[task.kind]}</span>
      </span>
      <div className="min-w-0">
        {mode === "time" ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              save({ date: form.date, time: form.time });
            }}
          >
            <span className="w-full text-[15px] font-semibold">{task.title}</span>
            <input type="date" className="field num w-auto" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Date" />
            <input type="time" className="field num w-auto" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} aria-label="Time" />
            <button type="submit" className="btn btn-ink" disabled={busy}>
              Save time
            </button>
            <button type="button" className="btn btn-text" onClick={() => setMode("view")}>
              Cancel
            </button>
          </form>
        ) : mode === "edit" ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              save(form);
            }}
          >
            <input className="field" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} aria-label="What this step is" />
            <textarea className="field min-h-20" value={form.brief} onChange={(e) => setForm({ ...form, brief: e.target.value })} aria-label="What Claude should write" />
            <div className="flex gap-2">
              <button type="submit" className="btn btn-ink" disabled={busy}>
                Save
              </button>
              <button type="button" className="btn btn-text" onClick={() => setMode("view")}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <p className="text-[15px] font-semibold">
              {task.title}
              {task.custom ? <span className="ml-2 text-[12px] font-normal text-slate">Added by you</span> : null}
            </p>
            <p className="mt-0.5 text-[14px] leading-relaxed text-slate">{brief}</p>
            {why ? (
              <p className="mt-1 text-[14px] leading-relaxed text-slate">
                <span className="font-medium text-ink">Why it helps:</span> {why}
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <p className="text-[13px] text-slate">{task.statusLine}</p>
              {editable ? (
                <>
                  <button type="button" className="btn btn-quiet px-3 py-1 text-[13px]" disabled={busy} onClick={doNow}>
                    {doing ? "Claude is writing it" : "Do it now"}
                  </button>
                  <button type="button" className={link} disabled={busy} onClick={() => setMode("time")}>
                    Change time
                  </button>
                  <button type="button" className={link} disabled={busy} onClick={() => setMode("edit")}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="text-[13px] text-slate underline-offset-4 hover:text-stop hover:underline"
                    disabled={busy}
                    onClick={() => start(async () => void (await removeTasksAction(launchId, [task.id])))}
                  >
                    Remove
                  </button>
                </>
              ) : task.status === "drafted" ? (
                <Link href={`/app?launch=${launchId}`} className={link}>
                  See it in the queue
                </Link>
              ) : null}
            </div>
          </>
        )}
        {note ? (
          <p role="status" className="mt-2 text-[14px] text-go">
            {note}{" "}
            <Link href={`/app?launch=${launchId}`} className="font-medium underline underline-offset-4">
              Open the queue
            </Link>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-[14px] text-stop">
            {error}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function AddTaskForm({ launchId, channels, defaultDate }: { launchId: string; channels: IntegrationId[]; defaultDate: string }) {
  const first = channels[0];
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    date: defaultDate,
    time: "09:00",
    channel: (first ?? "slack") as IntegrationId,
    kind: (first ? CATALOG[first].kinds[0] : "message") as ActionKind,
    title: "",
    brief: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!first) return null;

  if (!open) {
    return (
      <button type="button" className="btn btn-quiet mt-4" onClick={() => setOpen(true)}>
        Add a task
      </button>
    );
  }

  const kinds = CATALOG[form.channel].kinds;
  return (
    <form
      className="mt-4 space-y-3 rounded-[10px] border border-rule bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await addTaskAction(launchId, form);
          if (res.error) setError(res.error);
          else {
            setOpen(false);
            setForm({ ...form, title: "", brief: "" });
            setError(null);
          }
        });
      }}
    >
      <p className="text-[15px] font-semibold">New task</p>
      <div className="grid gap-2 sm:grid-cols-4">
        <input type="date" className="field num" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Date" required />
        <input type="time" className="field num" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} aria-label="Time" required />
        <select
          className="field"
          value={form.channel}
          aria-label="Tool"
          onChange={(e) => {
            const channel = e.target.value as IntegrationId;
            setForm({ ...form, channel, kind: CATALOG[channel].kinds[0]! });
          }}
        >
          {channels.map((c) => (
            <option key={c} value={c}>
              {CATALOG[c].name}
            </option>
          ))}
        </select>
        <select className="field" value={form.kind} aria-label="Kind" onChange={(e) => setForm({ ...form, kind: e.target.value as ActionKind })}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </div>
      <input className="field" placeholder="Title, like Customer webinar invite" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} aria-label="Title" required />
      <textarea className="field min-h-20" placeholder="What should it say and who is it for? Claude drafts it from this." value={form.brief} onChange={(e) => setForm({ ...form, brief: e.target.value })} aria-label="Brief" required />
      {error ? <p className="text-[14px] text-stop">{error}</p> : null}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-ink" disabled={busy}>
          {busy ? "Adding" : "Add task"}
        </button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
