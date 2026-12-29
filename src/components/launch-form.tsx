"use client";

import { useActionState, useState, useTransition } from "react";
import { createLaunchAction, quickStartAction } from "@/app/actions/launches";
import type { FormState } from "@/app/actions/types";
import type { Readiness } from "@/lib/integrations/focus";
import { LAUNCH_TYPE_INFO } from "@/lib/launch-types";
import { LAUNCH_TYPES, type IntegrationId, type LaunchType } from "@/lib/types";
import { toolColorByCategory } from "./tool-colors";

export type ToolOption = {
  id: IntegrationId;
  name: string;
  category: string;
  status: string;
  checked: boolean;
  locked: boolean;
  needsConnect?: boolean;
  /** One of the tools Ignita leans on by default to find users. */
  focus?: boolean;
  /** How ready it is on its own. The plan also looks at what else is picked. */
  state?: Readiness;
  /** Claude can plan for it right now, without connecting anything first. */
  ready?: boolean;
};

/** The tools in two groups, the focus ones first. */
export function toolGroups(tools: ToolOption[]): { title: string; tools: ToolOption[] }[] {
  return [
    { title: "Best for finding users", tools: tools.filter((t) => t.focus) },
    { title: "More tools", tools: tools.filter((t) => !t.focus) },
  ].filter((g) => g.tools.length);
}

type Defaults = {
  name?: string;
  type?: LaunchType;
  product?: string;
  audience?: string;
  goal?: string;
  goalTarget?: string;
  link?: string;
  launchDate?: string;
  channels?: IntegrationId[];
};

export function LaunchForm({
  tools,
  groups,
  minDate,
  defaultDate,
  canClaude,
}: {
  tools: ToolOption[];
  groups: Array<{ name: string; count: number }>;
  minDate: string;
  defaultDate: string;
  canClaude: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(createLaunchAction, {});
  const [defaults, setDefaults] = useState<Defaults>({});
  const [version, setVersion] = useState(0);
  const [link, setLink] = useState("");
  const [notes, setNotes] = useState("");
  const [filled, setFilled] = useState(false);
  const [manual, setManual] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [thinking, start] = useTransition();

  const v = { ...state.values, ...stringify(defaults) } as Record<string, string | undefined>;
  const chosenTools = defaults.channels ? new Set<string>(defaults.channels) : state.values?.channels ? new Set(state.values.channels.split(",")) : null;
  const chosenGroups = new Set((state.values?.groups ?? "").split("|").filter(Boolean));
  const type = (v.type as LaunchType) || "product";
  // The picked type changes the wording: a growth push has a start date, not a launch day.
  const [picked, setPicked] = useState<LaunchType | null>(null);
  const growth = (picked ?? type) === "growth";
  // The full form waits until Claude has filled it in, unless they would rather fill it in themselves.
  const showForm = !canClaude || filled || manual || Boolean(state.error) || Boolean(state.values);

  return (
    <div className="mt-8">
      {canClaude ? (
        <section className="rounded-[12px] border border-rule bg-white p-5">
          <label htmlFor="quickLink" className="block text-[15px] font-semibold">
            Paste your product link and Claude fills in the rest
          </label>
          <input
            id="quickLink"
            type="text"
            inputMode="url"
            autoComplete="url"
            className="field mt-2"
            placeholder="https://yourproduct.com"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            maxLength={2000}
          />
          <label htmlFor="quickNotes" className="mt-4 block text-[14px] font-medium">
            Anything your site doesn&apos;t say? Launch date, goal <span className="font-normal text-slate">(optional)</span>
          </label>
          <textarea
            id="quickNotes"
            className="field mt-2 min-h-16"
            placeholder="Launching on Product Hunt on the 20th. Goal is 300 signups."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn btn-ink"
              disabled={thinking || (!link.trim() && !notes.trim())}
              onClick={() =>
                start(async () => {
                  setQuickError(null);
                  const res = await quickStartAction({ link, notes });
                  if (res.error || !res.setup) {
                    setQuickError(res.error ?? "Claude could not fill this in.");
                    return;
                  }
                  const s = res.setup;
                  setPicked(null);
                  setDefaults({
                    name: s.name,
                    type: s.type,
                    product: s.product,
                    audience: s.audience,
                    goal: s.goal,
                    goalTarget: s.goalTarget == null ? "" : String(s.goalTarget),
                    link: s.link,
                    launchDate: s.launchDate,
                    channels: s.channels,
                  });
                  setFilled(true);
                  setVersion((n) => n + 1);
                })
              }
            >
              {thinking ? "Claude is reading your site" : "Fill it in"}
            </button>
            {!showForm ? (
              <button type="button" className="text-[14px] text-slate underline underline-offset-2" onClick={() => setManual(true)}>
                Or fill it in yourself
              </button>
            ) : null}
            {quickError ? (
              <span role="alert" className="text-[14px] text-stop">
                {quickError}
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      {showForm && filled ? (
        <p className="mt-6 rounded-md border border-rule bg-white px-4 py-3 text-[15px]">Claude filled this in for you. Check each field, then create your launch.</p>
      ) : null}

      {showForm ? (
      <form key={version} action={action} className="mt-8 space-y-7">
        <fieldset>
          <legend className="text-[15px] font-semibold">What are you planning?</legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {LAUNCH_TYPES.map((t) => (
              <label key={t} className="flex cursor-pointer gap-3 rounded-md border border-rule bg-white px-3 py-2.5 has-[:checked]:border-ink">
                <input type="radio" name="type" value={t} defaultChecked={type === t} onChange={() => setPicked(t)} className="mt-1 size-4 accent-[var(--color-ink)]" />
                <span>
                  <span className="block text-[15px] font-medium">{LAUNCH_TYPE_INFO[t].label}</span>
                  <span className="block text-[13px] leading-snug text-slate">{LAUNCH_TYPE_INFO[t].description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-7 sm:grid-cols-2">
          <Field label={growth ? "Name" : "Launch name"} htmlFor="name">
            <input id="name" name="name" className="field" defaultValue={v.name} placeholder={growth ? "Winter growth push" : "Spring release"} required maxLength={120} />
          </Field>
          <Field label={growth ? "Start date" : "Launch date"} hint={growth ? "Claude plans four weeks from here, then the next four." : undefined} htmlFor="launchDate">
            <input
              key={growth ? "start" : "launch"}
              id="launchDate"
              name="launchDate"
              type="date"
              className="field num"
              min={minDate}
              defaultValue={v.launchDate ?? (growth ? minDate : defaultDate)}
              required
            />
          </Field>
        </div>

        <Field label={growth ? "What is your product?" : "What are you launching?"} hint="Check this in your own words. Every post and message Claude writes only says what's here, so it never claims something your product doesn't do." htmlFor="product">
          <textarea id="product" name="product" className="field min-h-24" defaultValue={v.product} placeholder="A dashboard that tells finance teams why revenue moved, in plain English." required maxLength={1000} />
        </Field>

        <div className="grid gap-7 sm:grid-cols-2">
          <Field label="Who is it for?" htmlFor="audience">
            <input id="audience" name="audience" className="field" defaultValue={v.audience} placeholder="Finance leads at B2B SaaS companies" required maxLength={500} />
          </Field>
          <Field label="Product page link" hint="Required. Claude reads this page to learn your product, and every post links to it." htmlFor="link">
            <input id="link" name="link" type="url" className="field" defaultValue={v.link} placeholder="https://yourproduct.com" required maxLength={2000} />
          </Field>
        </div>

        <Field
          label="Goal"
          hint={`${growth ? "What counts as a good month." : "What counts as a good launch."} Put a number in it and Ignita tracks it.`}
          htmlFor="goal"
        >
          <input id="goal" name="goal" className="field" defaultValue={v.goal} placeholder={growth ? "50 new trials a month" : "300 trial signups in the first week"} required maxLength={500} />
        </Field>

        <Field label="Voice" hint="Optional. How should this launch sound?" htmlFor="voice">
          <input id="voice" name="voice" className="field" defaultValue={v.voice} placeholder="Direct and warm. No hype, no emojis." maxLength={500} />
        </Field>

        <div>
          <p className="text-[15px] font-semibold">People to reach personally</p>
          <p className="mt-0.5 mb-3 text-[13px] text-slate">Claude writes each person their own email and only ever sends to people you list. Anyone on your do not contact list is left out.</p>
          {groups.length ? (
            <div className="mb-3 flex flex-wrap gap-2">
              {groups.map((g) => (
                <label key={g.name} className="flex cursor-pointer items-center gap-2 rounded-md border border-rule bg-white px-3 py-1.5 text-[14px] has-[:checked]:border-ink">
                  <input type="checkbox" name="groups" value={g.name} defaultChecked={chosenGroups.has(g.name)} className="size-4 accent-[var(--color-ink)]" />
                  {g.name} <span className="text-slate">{g.count}</span>
                </label>
              ))}
            </div>
          ) : null}
          <label htmlFor="contacts" className="sr-only">
            More contacts
          </label>
          <textarea id="contacts" name="contacts" className="field num min-h-24" defaultValue={v.contacts} placeholder={"Add people one per line as Name, email\nMia Chen, mia@northwind.com"} />
        </div>

        <fieldset>
          <legend className="text-[15px] font-semibold">Tools Claude can use</legend>
          {toolGroups(tools).map((group) => (
            <div key={group.title} className="mt-4">
              <p className="text-[14px] font-medium text-slate">{group.title}</p>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.tools.map((tool) => (
                  <li key={tool.id}>
                    <label className={`flex h-full items-start gap-3 rounded-md border border-rule bg-white px-3 py-2.5 has-[:checked]:border-ink ${tool.locked ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
                      <input
                        type="checkbox"
                        name="channels"
                        value={tool.id}
                        disabled={tool.locked}
                        defaultChecked={!tool.locked && (chosenTools ? chosenTools.has(tool.id) : tool.checked)}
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
            </div>
          ))}
        </fieldset>

        {state.error ? (
          <p role="alert" className="rounded-md border border-stop/30 bg-stop/5 px-4 py-3 text-[15px] text-stop">
            {state.error}
          </p>
        ) : null}

        <div className="flex items-center gap-4">
          <button type="submit" className="btn btn-ink" disabled={pending}>
            {pending ? "Building the plan" : growth ? "Start the growth push" : "Create launch and build the plan"}
          </button>
          {pending ? <span className="text-[14px] text-slate">Claude is reading your product page and planning every day. This takes about a minute.</span> : null}
        </div>
      </form>
      ) : null}
    </div>
  );
}

function stringify(d: Defaults): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(d)) if (typeof val === "string") out[k] = val;
  return out;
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
