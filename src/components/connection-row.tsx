"use client";

import { useState, useTransition } from "react";
import { disconnectAction, saveWebhookAction, setTrustAction } from "@/app/actions";
import type { IntegrationId, Trust } from "@/lib/types";
import { toolColorByCategory } from "./tool-colors";

export type ConnectionView = {
  id: IntegrationId;
  name: string;
  category: string;
  does: string;
  method: "google" | "webhook" | "handoff";
  handoffNote?: string;
  webhookLabel?: string;
  webhookPlaceholder?: string;
  googleScope?: "gmail" | "calendar";
  googleReady: boolean;
  connected: boolean;
  label: string | null;
  trust: Trust;
  demo: boolean;
};

export function ConnectionRow({ tool }: { tool: ConnectionView }) {
  const [busy, start] = useTransition();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const status = tool.connected
    ? tool.label
      ? `Connected as ${tool.label}`
      : "Connected"
    : tool.method === "handoff"
      ? "Ready, no setup needed"
      : tool.demo
        ? "Not connected. Simulated in demo mode."
        : "Not connected";

  const usable = tool.connected || tool.method === "handoff" || tool.demo;

  return (
    <li className="grid gap-x-8 gap-y-4 border-t border-rule py-6 md:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[17px] font-semibold">
          <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: toolColorByCategory(tool.category) }} />
          {tool.name}
          <span className="text-[13px] font-normal text-slate">{tool.category}</span>
        </p>
        <p className="mt-1 text-[15px] leading-relaxed">{tool.does}</p>
        <p className={`mt-1 text-[13px] ${tool.connected ? "font-medium text-go" : "text-slate"}`}>{status}</p>
        {tool.method === "handoff" && tool.handoffNote ? (
          <p className="mt-1 max-w-[60ch] text-[13px] leading-relaxed text-slate">{tool.handoffNote}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3">
        {tool.method === "google" && !tool.connected ? (
          tool.googleReady ? (
            <a href={`/api/connect/google?scope=${tool.googleScope}`} className="btn btn-ink self-start">
              Connect with Google
            </a>
          ) : (
            <p className="text-[13px] text-slate">Needs Google OAuth keys. See below.</p>
          )
        ) : null}

        {tool.method === "webhook" && !tool.connected ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await saveWebhookAction(tool.id, url);
                setError(res.error ?? null);
                if (!res.error) setUrl("");
              });
            }}
          >
            <label htmlFor={`hook-${tool.id}`} className="text-[13px] text-slate">
              {tool.webhookLabel}
            </label>
            <input
              id={`hook-${tool.id}`}
              type="url"
              className="field"
              placeholder={tool.webhookPlaceholder}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
            />
            <button type="submit" className="btn btn-ink self-start" disabled={busy || !url}>
              {busy ? "Connecting" : `Connect ${tool.name}`}
            </button>
          </form>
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
                {value === "ask" ? "Ask me first" : "Send it at its time without asking"}
              </label>
            ))}
          </fieldset>
        ) : null}

        {tool.connected ? (
          <button
            type="button"
            className="btn btn-text self-start px-0 text-stop hover:text-stop"
            disabled={busy}
            onClick={() => start(async () => disconnectAction(tool.id))}
          >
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
