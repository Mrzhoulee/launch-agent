"use client";

import { useState, useTransition } from "react";
import { connectFieldsAction, disconnectAction, setTrustAction } from "@/app/actions/workspace";
import { pinterestBoardsAction, setPinterestBoardAction } from "@/app/actions/social";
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
  /** Not on the workspace's plan. */
  locked: boolean;
  /** Sign in on the tool's own website: ready, needs the server set up, or not offered. */
  signIn: "ready" | "setup" | null;
  /** The tool's own rules want a person's OK on every post. */
  alwaysAsk: boolean;
};

export function ConnectionRow({ tool }: { tool: ConnectionView }) {
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const status = tool.locked
    ? tool.connected
      ? "Connected, but not used on your plan"
      : "On Starter and up"
    : tool.connected
    ? tool.label
      ? `Connected: ${tool.label}`
      : "Connected"
    : tool.method === "handoff"
      ? "Ready, no setup needed"
      : tool.demo && tool.role === "channel"
        ? "Not connected. Simulated in demo mode."
        : "Not connected";
  const usable = !tool.locked && tool.role === "channel" && (tool.connected || tool.method === "handoff" || tool.demo);

  return (
    <li className="grid gap-x-8 gap-y-4 border-t border-rule py-5 md:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-[17px] font-semibold">
          <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: toolColorByCategory(tool.category) }} />
          {tool.name}
          {tool.role === "channel" ? (
            <span className="text-[12px] font-medium text-slate">{tool.direct ? "Sends for you" : "You post it, Claude fills it in"}</span>
          ) : null}
          {tool.locked ? <span className="rounded-full bg-dawn/30 px-2 py-0.5 text-[12px] font-semibold text-ink">Starter and up</span> : null}
          {tool.role === "publisher" ? (
            <span className="rounded-full bg-go/10 px-2 py-0.5 text-[12px] font-semibold text-go">Recommended: posts for you everywhere</span>
          ) : null}
        </p>
        <p className="mt-1 text-[15px] leading-relaxed">{tool.does}</p>
        <p className={`mt-1 text-[13px] ${tool.connected && !tool.locked ? "font-medium text-go" : "text-slate"}`}>{status}</p>
        {tool.method === "handoff" && tool.handoffNote ? <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-slate">{tool.handoffNote}</p> : null}
      </div>

      <div className="flex flex-col gap-3">
        {tool.locked ? (
          <a href="/app/billing" className="btn btn-ink self-start">
            Upgrade to use {tool.name}
          </a>
        ) : null}

        {!tool.locked && !tool.connected && tool.signIn === "ready" ? (
          <a href={`/api/connect/oauth/${tool.id}`} className="btn btn-ink self-start">
            Sign in with {tool.name}
          </a>
        ) : null}

        {!tool.locked && tool.connected && tool.signIn === "ready" ? (
          <a href={`/api/connect/oauth/${tool.id}`} className="btn btn-quiet self-start">
            Sign in again
          </a>
        ) : null}

        {!tool.locked && !tool.connected && (tool.method === "google" || tool.method === "canva") ? (
          tool.oauthReady ? (
            <a href={tool.method === "google" ? `/api/connect/google?scope=${tool.googleScope}` : "/api/connect/canva"} className="btn btn-ink self-start">
              Connect {tool.name}
            </a>
          ) : (
            <p className="text-[13px] text-slate">The server needs {tool.method === "google" ? "Google" : "Canva"} OAuth keys first. See the note at the bottom.</p>
          )
        ) : null}

        {!tool.locked && tool.connected && tool.method === "google" && tool.oauthReady ? (
          <a href={`/api/connect/google?scope=${tool.googleScope}`} className="btn btn-quiet self-start">
            Reconnect {tool.name}
          </a>
        ) : null}

        {!tool.locked && !tool.connected && tool.method === "fields" ? (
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
                <div key={f.name}>
                  <label className="block text-[13px] text-slate">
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
                  {f.links?.length ? (
                    <p className="mt-1 flex flex-wrap gap-x-3 text-[12px]">
                      {f.links.map((l) => (
                        <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline underline-offset-4">
                          {l.text}
                        </a>
                      ))}
                    </p>
                  ) : null}
                </div>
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
            <button type="button" className={`btn self-start ${tool.signIn === "ready" ? "btn-text px-0" : "btn-ink"}`} onClick={() => setOpen(true)}>
              {tool.signIn === "ready" ? "Or paste a key or link instead" : `Connect ${tool.name}`}
            </button>
          )
        ) : null}

        {!tool.locked && tool.connected && tool.id === "pinterest" ? <BoardPicker /> : null}

        {usable && tool.alwaysAsk ? (
          <p className="text-[13px] leading-relaxed text-slate">Always asks you first. {tool.name} wants your OK on every post.</p>
        ) : null}

        {usable && !tool.alwaysAsk ? (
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

/** Changes which Pinterest board Pins go on. The boards are read from Pinterest when it opens. */
function BoardPicker() {
  const [busy, start] = useTransition();
  const [boards, setBoards] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      {boards ? (
        <label className="block text-[13px] text-slate">
          Pin to this board
          <select
            className="field mt-1"
            defaultValue=""
            disabled={busy}
            onChange={(e) => {
              const id = e.target.value;
              if (!id) return;
              start(async () => {
                const res = await setPinterestBoardAction(id);
                setError(res.error ?? null);
                if (!res.error) setBoards(null);
              });
            }}
          >
            <option value="">Choose a board</option>
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <button
          type="button"
          className="btn btn-quiet self-start"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const res = await pinterestBoardsAction();
              if ("error" in res) setError(res.error);
              else setBoards(res.boards);
            })
          }
        >
          {busy ? "Reading your boards" : "Change board"}
        </button>
      )}
      {error ? (
        <p role="alert" className="mt-1 text-[13px] text-stop">
          {error}
        </p>
      ) : null}
    </div>
  );
}
