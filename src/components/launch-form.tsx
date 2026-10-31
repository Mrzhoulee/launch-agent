"use client";

import { useActionState } from "react";
import { createLaunchAction, type FormState } from "@/app/actions";
import type { IntegrationId } from "@/lib/types";
import { toolColorByCategory } from "./tool-colors";

export type ToolOption = {
  id: IntegrationId;
  name: string;
  category: string;
  status: string;
  checked: boolean;
};

export function LaunchForm({ tools, minDate, defaultDate }: { tools: ToolOption[]; minDate: string; defaultDate: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createLaunchAction, {});
  const v = state.values ?? {};
  const chosen = v.channels ? new Set(v.channels.split(",")) : null;

  return (
    <form action={action} className="mt-8 space-y-7">
      <Field label="Launch name" htmlFor="name">
        <input id="name" name="name" className="field" defaultValue={v.name} placeholder="Spring release" required maxLength={120} />
      </Field>

      <Field label="What are you launching?" hint="A sentence or two. The agent only says what you put here." htmlFor="product">
        <textarea
          id="product"
          name="product"
          className="field min-h-24"
          defaultValue={v.product}
          placeholder="A dashboard that tells finance teams why revenue moved, in plain English."
          required
          maxLength={1000}
        />
      </Field>

      <div className="grid gap-7 sm:grid-cols-2">
        <Field label="Who is it for?" htmlFor="audience">
          <input id="audience" name="audience" className="field" defaultValue={v.audience} placeholder="Finance leads at B2B SaaS companies" required maxLength={500} />
        </Field>
        <Field label="Launch date" htmlFor="launchDate">
          <input id="launchDate" name="launchDate" type="date" className="field num" min={minDate} defaultValue={v.launchDate ?? defaultDate} required />
        </Field>
      </div>

      <Field label="Goal" hint="What counts as a good launch." htmlFor="goal">
        <input id="goal" name="goal" className="field" defaultValue={v.goal} placeholder="300 trial signups in the first week" required maxLength={500} />
      </Field>

      <Field label="Voice" hint="Optional. How should it sound?" htmlFor="voice">
        <input id="voice" name="voice" className="field" defaultValue={v.voice} placeholder="Direct and warm. No hype, no emojis." maxLength={500} />
      </Field>

      <Field
        label="Contacts for personal outreach"
        hint="Optional. One per line as Name, email. The agent writes each person their own email and only ever sends to people on this list."
        htmlFor="contacts"
      >
        <textarea
          id="contacts"
          name="contacts"
          className="field num min-h-28"
          defaultValue={v.contacts}
          placeholder={"Mia Chen, mia@northwind.com\nSam Ortiz, sam@globex.io"}
        />
      </Field>

      <fieldset>
        <legend className="text-[15px] font-semibold">Tools the agent can use</legend>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {tools.map((tool) => (
            <li key={tool.id}>
              <label className="flex cursor-pointer items-start gap-3 rounded-md border border-rule bg-white px-3 py-2.5 has-[:checked]:border-ink">
                <input
                  type="checkbox"
                  name="channels"
                  value={tool.id}
                  defaultChecked={chosen ? chosen.has(tool.id) : tool.checked}
                  className="mt-1 size-4 accent-[var(--color-ink)]"
                />
                <span>
                  <span className="flex items-center gap-1.5 text-[15px] font-medium">
                    <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: toolColorByCategory(tool.category) }} />
                    {tool.name}
                  </span>
                  <span className="block text-[13px] text-slate">{tool.status}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      {state.error ? (
        <p role="alert" className="rounded-md border border-stop/30 bg-stop/5 px-4 py-3 text-[15px] text-stop">
          {state.error}
        </p>
      ) : null}

      <div className="flex items-center gap-4">
        <button type="submit" className="btn btn-ink" disabled={pending}>
          {pending ? "Building the plan" : "Create launch and build the plan"}
        </button>
        {pending ? <span className="text-[14px] text-slate">This can take a minute with Claude.</span> : null}
      </div>
    </form>
  );
}

function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-[15px] font-semibold">
        {label}
      </label>
      {hint ? <p className="mt-0.5 mb-2 text-[13px] text-slate">{hint}</p> : <div className="mb-2" />}
      {children}
    </div>
  );
}
