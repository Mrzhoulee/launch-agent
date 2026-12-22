"use client";

import { useActionState, useState } from "react";
import { changePasswordAction } from "@/app/actions/accounts";
import { saveSettingsAction } from "@/app/actions/workspace";
import type { FormState } from "@/app/actions/types";

export type SettingsView = {
  name: string;
  timezone: string;
  lookaheadHours: number;
  quietStart: number | null;
  quietEnd: number | null;
  senderName: string;
  voice: string;
  bannedWords: string[];
  alertChannel: string | null;
};

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, h)));

export function SettingsForm({ settings, zones, alertOptions }: { settings: SettingsView; zones: string[]; alertOptions: Array<{ id: string; name: string }> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveSettingsAction, {});
  const [quiet, setQuiet] = useState(settings.quietStart != null && settings.quietEnd != null);

  return (
    <form action={action} className="space-y-10">
      <Group title="Workspace">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Company name" htmlFor="s-name">
            <input id="s-name" name="name" className="field" defaultValue={settings.name} required maxLength={80} />
          </Field>
          <Field label="Timezone" htmlFor="s-tz">
            <select id="s-tz" name="timezone" className="field" defaultValue={settings.timezone}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Group>

      <Group title="The agent" hint="It runs in the cloud every few minutes, whether or not anyone is online.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Draft this far ahead" htmlFor="s-look">
            <select id="s-look" name="lookahead" className="field" defaultValue={String(settings.lookaheadHours)}>
              <option value="24">24 hours</option>
              <option value="48">48 hours</option>
              <option value="72">72 hours</option>
            </select>
          </Field>
          <Field label="Tell the team when drafts are waiting" htmlFor="s-alert">
            <select id="s-alert" name="alertChannel" className="field" defaultValue={settings.alertChannel ?? ""}>
              <option value="">No alerts</option>
              {alertOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="mt-5 flex items-center gap-2 text-[15px]">
          <input type="checkbox" name="quiet" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} className="size-4 accent-[var(--color-ink)]" />
          Quiet hours: nothing is sent during these hours
        </label>
        {quiet ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[15px]">
            <span>From</span>
            <select name="quietStart" className="field w-auto" defaultValue={String(settings.quietStart ?? 22)} aria-label="Quiet hours start">
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
            <span>to</span>
            <select name="quietEnd" className="field w-auto" defaultValue={String(settings.quietEnd ?? 7)} aria-label="Quiet hours end">
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </Group>

      <Group title="How Claude writes" hint="Applies to every launch. Each launch can add its own voice on top.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Sender name for sign offs" htmlFor="s-sender">
            <input id="s-sender" name="senderName" className="field" defaultValue={settings.senderName} placeholder="Otto" maxLength={80} />
          </Field>
          <Field label="Words Claude must never use" htmlFor="s-banned">
            <input id="s-banned" name="bannedWords" className="field" defaultValue={settings.bannedWords.join(", ")} placeholder="revolutionary, game changer, synergy" />
          </Field>
        </div>
        <div className="mt-5">
          <Field label="Brand voice" htmlFor="s-voice">
            <textarea id="s-voice" name="voice" className="field min-h-24" defaultValue={settings.voice} placeholder="Plain and confident. Short sentences. Speak to builders, not buyers. No emojis." maxLength={1000} />
          </Field>
        </div>
      </Group>

      <div className="flex items-center gap-3">
        <button type="submit" className="btn btn-ink" disabled={pending}>
          {pending ? "Saving" : "Save settings"}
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

export function PasswordForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <input type="password" name="current" className="field" placeholder="Current password" autoComplete="current-password" required aria-label="Current password" />
        <input type="password" name="next" className="field" placeholder="New password, 10 characters or more" autoComplete="new-password" required minLength={10} aria-label="New password" />
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" className="btn btn-quiet" disabled={pending}>
          Change password
        </button>
        {state.error ? <span className="text-[14px] text-stop">{state.error}</span> : state.message ? <span className="text-[14px] text-go">{state.message}</span> : null}
      </div>
    </form>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="text-[18px] font-semibold">{title}</legend>
      {hint ? <p className="mt-1 mb-4 text-[14px] text-slate">{hint}</p> : <div className="mb-4" />}
      {children}
    </fieldset>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-[13px] text-slate">
        {label}
      </label>
      {children}
    </div>
  );
}
