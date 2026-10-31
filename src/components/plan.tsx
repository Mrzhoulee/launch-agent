"use client";

import { useState, useTransition } from "react";
import { addTaskAction, removeTasksAction, updateTaskAction } from "@/app/actions/launches";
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

/** One task in the plan. Planned tasks can be edited or removed until the agent drafts them. */
export function TaskRow({ launchId, task }: { launchId: string; task: PlanTask }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ date: task.dueDate, time: task.dueTime, title: task.title, brief: task.brief });
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const editable = task.status === "planned";

  return (
    <li className={`grid gap-x-6 gap-y-1 border-b border-rule py-4 sm:grid-cols-[56px_150px_minmax(0,1fr)] ${task.status === "skipped" ? "opacity-50" : ""}`}>
      <span className="num text-[14px] text-slate">{task.dueTime}</span>
      <span>
        <ToolChip id={task.channel} />
        <span className="block text-[12px] text-slate">{KIND_LABEL[task.kind]}</span>
      </span>
      <div className="min-w-0">
        {editing ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await updateTaskAction(launchId, task.id, form);
                if (res.error) setError(res.error);
                else setEditing(false);
              });
            }}
          >
            <div className="flex flex-wrap gap-2">
              <input type="date" className="field num w-auto" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Date" />
              <input type="time" className="field num w-auto" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} aria-label="Time" />
            </div>
            <input className="field" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} aria-label="Title" />
            <textarea className="field min-h-20" value={form.brief} onChange={(e) => setForm({ ...form, brief: e.target.value })} aria-label="Brief" />
            {error ? <p className="text-[14px] text-stop">{error}</p> : null}
            <div className="flex gap-2">
              <button type="submit" className="btn btn-ink" disabled={busy}>
                Save
              </button>
              <button type="button" className="btn btn-text" onClick={() => setEditing(false)}>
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
            <p className="mt-0.5 text-[14px] leading-relaxed text-slate">{task.brief}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
              <p className="text-[13px] font-medium">{task.statusLine}</p>
              {editable ? (
                <>
                  <button type="button" className="text-[13px] text-slate underline-offset-4 hover:text-ink hover:underline" onClick={() => setEditing(true)}>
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
              ) : null}
            </div>
          </>
        )}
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
