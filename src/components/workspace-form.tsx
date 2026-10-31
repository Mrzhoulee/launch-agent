"use client";

import { useActionState } from "react";
import { saveWorkspaceAction, type FormState } from "@/app/actions";

export function WorkspaceForm({
  name,
  timezone,
  nightHour,
  zones,
}: {
  name: string;
  timezone: string;
  nightHour: number;
  /** Computed on the server so the list matches during hydration. */
  zones: string[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveWorkspaceAction, {});

  return (
    <form action={action} className="mt-4 grid gap-5 sm:grid-cols-3">
      <div>
        <label htmlFor="ws-name" className="mb-1 block text-[13px] text-slate">
          Company name
        </label>
        <input id="ws-name" name="name" className="field" defaultValue={name} required maxLength={80} />
      </div>
      <div>
        <label htmlFor="ws-tz" className="mb-1 block text-[13px] text-slate">
          Timezone
        </label>
        <select id="ws-tz" name="timezone" className="field" defaultValue={timezone}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="ws-hour" className="mb-1 block text-[13px] text-slate">
          Night shift starts at
        </label>
        <select id="ws-hour" name="nightHour" className="field num" defaultValue={String(nightHour)}>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, h)))}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-3 sm:col-span-3">
        <button type="submit" className="btn btn-ink" disabled={pending}>
          {pending ? "Saving" : "Save workspace"}
        </button>
        {state.error ? (
          <span role="alert" className="text-[14px] text-stop">
            {state.error}
          </span>
        ) : state.saved && !pending ? (
          <span role="status" className="text-[14px] text-go">
            Saved.
          </span>
        ) : null}
      </div>
    </form>
  );
}
