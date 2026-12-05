"use client";

import { useState, useTransition } from "react";
import { connectFieldsAction, disconnectAction, setTrustAction } from "@/app/actions/workspace";
import type { Field } from "@/lib/integrations/catalog";
import type { IntegrationId, Trust } from "@/lib/types";
import { toolColorByCategory } from "./tool-colors";

export type ConnectionView = {
  id: IntegrationId;
  name: string;
  category: string;
  role: "channel" | "creative" | "prep" | "automation" | "metrics" | "publisher";
  does: string;
  method: "google" | "canva" | "fields" | "handoff";
  fields: Field[];
  handoffNote?: string;
  googleScope?: "gmail" | "calendar";
  oauthReady: boolean;
  connected: boolean;
  label: string | null;
  trust: Trust;
  demo: boolean;
  direct: boolean;
};

export function ConnectionRow({ tool }: { tool: ConnectionView }) {
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const status = tool.connected
    ? tool.label
      ? `Connected: ${tool.label}`
      : "Connected"
    : tool.method === "handoff"
      ? "Ready, no setup needed"
      : tool.demo && tool.role === "channel"
        ? "Not connected. Simulated in demo mode."
        : "Not connected";
  const usable = tool.role === "channel" && (tool.connected || tool.method === "handoff" || tool.demo);

  return (
    <li className="grid gap-x-8 gap-y-4 border-t border-rule py-5 md:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-[17px] font-semibold">
          <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: toolColorByCategory(tool.category) }} />
          {tool.name}
          {tool.role === "channel" ? (
            <span className="text-[12px] font-medium text-slate">{tool.direct ? "Sends for you" : "You post it, Claude fills it in"}</span>
          ) : null}
          {tool.role === "publisher" ? (
            <span className="rounded-full bg-go/10 px-2 py-0.5 text-[12px] font-semibold text-go">Recommended: posts for you everywhere</span>
          ) : null}
        </p>
        <p className="mt-1 text-[15px] leading-relaxed">{tool.does}</p>
        <p className={`mt-1 text-[13px] ${tool.connected ? "font-medium text-go" : "text-slate"}`}>{status}</p>
        {tool.method === "handoff" && tool.handoffNote ? <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-slate">{tool.handoffNote}</p> : null}
      </div>

      <div className="flex flex-col gap-3">
        {!tool.connected && (tool.method === "google" || tool.method === "canva") ? (
          tool.oauthReady ? (
            <a href={tool.method === "google" ? `/api/connect/google?scope=${tool.googleScope}` : "/api/connect/canva"} className="btn btn-ink self-start">
              Connect {tool.name}
            </a>
          ) : (
            <p className="text-[13px] text-slate">The server needs {tool.method === "google" ? "Google" : "Canva"} OAuth keys first. See the note at the bottom.</p>
          )
        ) : null}

        {tool.connected && tool.method === "google" && tool.oauthReady ? (
          <a href={`/api/connect/google?scope=${tool.googleScope}`} className="btn btn-quiet self-start">
            Reconnect {tool.name}
          </a>
        ) : null}

        {!tool.connected && tool.method === "fields" ? (
          open ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                start(async () => {
                  const res = await connectFieldsAction(tool.id, values);
                  setError(res.error ?? null);
                  if (!res.error) {
                    setValues({});
                    setOpen(false);
                  }
                });
              }}
            >
              {tool.fields.map((f) => (
                <label key={f.name} className="text-[13px] text-slate">
                  {f.label}
                  {f.optional ? " (optional)" : ""}
                  <input
                    className="field mt-1"
                    type={f.secret ? "password" : "text"}
                    autoComplete="off"
                    placeholder={f.placeholder}
                    value={values[f.name] ?? ""}
                    onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
                    required={!f.optional}
                  />
                  {f.hint ? <span className="mt-1 block text-[12px] leading-snug">{f.hint}</span> : null}
                </label>
              ))}
              <div className="flex gap-2">
                <button type="submit" className="btn btn-ink" disabled={busy}>
                  {busy ? "Connecting" : "Connect"}
                </button>
                <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="btn btn-ink self-start" onClick={() => setOpen(true)}>
              Connect {tool.name}
            </button>
          )
        ) : null}

        {usable ? (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[13px] text-slate">When a draft is ready</legend>
            {(["ask", "auto"] as const).map((value) => (
              <label key={value} className="flex cursor-pointer items-center gap-2 text-[14px]">
                <input
                  type="radio"
                  name={`trust-${tool.id}`}
                  value={value}
                  defaultChecked={tool.trust === value}
                  disabled={busy}
                  onChange={() => start(async () => setTrustAction(tool.id, value))}
                  className="size-4 accent-[var(--color-ink)]"
                />
                {value === "ask" ? "Ask me first" : "Send at its time without asking"}
              </label>
            ))}
          </fieldset>
        ) : null}

        {tool.connected ? (
          <button type="button" className="btn btn-text self-start px-0 text-stop hover:text-stop" disabled={busy} onClick={() => start(async () => disconnectAction(tool.id))}>
            Disconnect
          </button>
        ) : null}
        {error ? (
          <p role="alert" className="text-[13px] text-stop">
            {error}
          </p>
        ) : null}
      </div>
    </li>
  );
}
