"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  approveAction,
  bulkDecideAction,
  canvaDesignAction,
  rescheduleAction,
  polishAction,
  rewriteAction,
  runAgentAction,
  sendNowAction,
  skipAction,
  unscheduleAction,
} from "@/app/actions/queue";
import { checkPayload } from "@/lib/checks";
import { CATALOG, missingMedia, publisherWouldAutomate } from "@/lib/integrations/catalog";
import { clipScript, clipToSrt } from "@/lib/srt";
import type { ActionAsset, ActionPayload, IntegrationId } from "@/lib/types";
import { PayloadEditor, PayloadView } from "./payload";
import { ToolChip } from "./tool-chip";
import { ConsentLine } from "./video-settings";

export type QueueItemData = {
  id: string;
  integrationId: IntegrationId;
  payload: ActionPayload;
  when: string;
  date: string;
  time: string;
  taskTitle: string;
  limit?: number;
  listingLimits?: { title?: number; tagline?: number };
  assets: ActionAsset[];
};

export type QueueGroup = { launchId: string; launchName: string; items: QueueItemData[] };

type Shared = { bannedWords: string[]; canClaude: boolean; canCanva: boolean; capcut: boolean; publisher: boolean; signedIn: IntegrationId[] };

/** The approval queue: grouped by launch, with selection for bulk decisions. */
export function QueueList({ groups, ...shared }: { groups: QueueGroup[] } & Shared) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const all = useMemo(() => groups.flatMap((g) => g.items.map((i) => i.id)), [groups]);
  const live = [...selected].filter((id) => all.includes(id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const decide = (decision: "approve" | "skip", ids: string[]) =>
    start(async () => {
      const res = await bulkDecideAction(ids, decision);
      setNote(res.error ?? res.message ?? null);
      setSelected(new Set());
    });

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-2 flex flex-wrap items-center gap-3 bg-paper/95 px-2 py-3 backdrop-blur">
        <label className="flex items-center gap-2 text-[14px]">
          <input
            type="checkbox"
            className="size-4 accent-[var(--color-ink)]"
            checked={live.length > 0 && live.length === all.length}
            onChange={(e) => setSelected(e.target.checked ? new Set(all) : new Set())}
          />
          {live.length ? `${live.length} selected` : "Select all to approve or deny together"}
        </label>
        {live.length ? (
          <>
            <button type="button" className="btn btn-go" disabled={busy} onClick={() => decide("approve", live)}>
              {busy ? "Working" : `Approve ${live.length}`}
            </button>
            <button type="button" className="btn border border-stop/40 bg-white text-stop hover:bg-stop/5" disabled={busy} onClick={() => decide("skip", live)}>
              Deny {live.length}
            </button>
          </>
        ) : null}
        {note ? (
          <span role="status" className="text-[14px] text-slate">
            {note}
          </span>
        ) : null}
      </div>

      {groups.map((group) => (
        <div key={group.launchId} className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <Link href={`/app/launches/${group.launchId}`} className="text-[16px] font-semibold hover:underline">
              {group.launchName}
            </Link>
            {group.items.length > 1 ? (
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => decide("approve", group.items.map((i) => i.id))}>
                Approve all {group.items.length}
              </button>
            ) : null}
          </div>
          <ul>
            {group.items.map((item) => (
              <QueueItem key={item.id} item={item} selected={selected.has(item.id)} onSelect={() => toggle(item.id)} {...shared} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function QueueItem({ item, selected, onSelect, bannedWords, canClaude, canCanva, capcut, publisher, signedIn }: { item: QueueItemData; selected: boolean; onSelect: () => void } & Shared) {
  const [mode, setMode] = useState<"view" | "edit" | "rewrite" | "move">("view");
  const [draft, setDraft] = useState<ActionPayload>(item.payload);
  const [instruction, setInstruction] = useState("");
  const [when, setWhen] = useState({ date: item.date, time: item.time });
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const current = mode === "edit" ? draft : item.payload;
  const problems = checkPayload(current, { limit: item.limit, bannedWords, listingLimits: item.listingLimits, tool: item.integrationId });
  const signedInHere = signedIn.includes(item.integrationId);
  const missing = signedInHere ? missingMedia(item.integrationId, current, item.assets.some((a) => a.type === "image")) : null;

  const run = (fn: () => Promise<{ error?: string; message?: string } | void>, after?: () => void) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (res && res.error) setError(res.error);
      else {
        if (res && res.message) setInfo(res.message);
        after?.();
      }
    });

  const recipient = item.payload.kind === "email" ? (item.payload.toName ? `${item.payload.toName} <${item.payload.to}>` : item.payload.to) : null;

  return (
    <li className={`mb-3 rounded-[10px] border bg-white px-4 py-4 sm:px-5 ${selected ? "border-ink" : "border-rule"}`}>
      <div className="flex items-start gap-3">
        <input type="checkbox" aria-label={`Select ${item.taskTitle}`} className="mt-1 size-4 shrink-0 accent-[var(--color-ink)]" checked={selected} onChange={onSelect} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ToolChip id={item.integrationId} />
            <span className="text-[15px] font-semibold">{item.taskTitle}</span>
          </div>
          <p className="num mt-1 text-[13px] text-slate">
            Goes out {item.when}
            {recipient ? ` to ${recipient}` : ""}
          </p>
          {publisherWouldAutomate(item.integrationId, publisher) && !signedInHere ? (
            <p className="mt-1 text-[13px] text-[#8a5a12]">
              After you approve, you post this yourself in {CATALOG[item.integrationId].name}.{" "}
              <Link href="/app/tools" className="font-medium underline underline-offset-4">
                Connect Buffer or Postiz
              </Link>{" "}
              and Claude posts it for you.
            </p>
          ) : null}
          {missing ? (
            <p className="mt-1 text-[13px] text-[#8a5a12]">
              {missing === "video"
                ? `Press Edit and add a video link, and Claude posts it to ${CATALOG[item.integrationId].name} for you. Without one, you post it yourself.`
                : `${CATALOG[item.integrationId].name} needs an image. Send one from Post images and Claude posts it for you. Without one, you post it yourself.`}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-3 min-w-0 sm:pl-7">
        {mode === "edit" ? (
          <PayloadEditor value={draft} onChange={setDraft} limit={item.limit} idPrefix={`e-${item.id}`} tool={item.integrationId} />
        ) : (
          <PayloadView payload={item.payload} limit={item.limit} tool={item.integrationId} />
        )}

        {problems.length ? (
          <ul className="mt-3 space-y-1">
            {problems.map((p) => (
              <li key={p} className="text-[14px] text-[#8a5a12]">
                {p}
              </li>
            ))}
          </ul>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 text-[14px] text-stop">
            {error}
          </p>
        ) : null}
        {info ? (
          <p role="status" className="mt-3 text-[14px] text-go">
            {info}
          </p>
        ) : null}

        {mode === "rewrite" ? (
          <form
            className="mt-4 flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => rewriteAction(item.id, instruction), () => {
                setMode("view");
                setInstruction("");
              });
            }}
          >
            <label htmlFor={`rw-${item.id}`} className="sr-only">
              How should Claude change it?
            </label>
            <input
              id={`rw-${item.id}`}
              className="field"
              placeholder="Shorter, more casual, mention the free plan..."
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-ink" disabled={busy || !instruction.trim()}>
              {busy ? "Rewriting" : "Rewrite"}
            </button>
            <button type="button" className="btn btn-text" onClick={() => setMode("view")}>
              Cancel
            </button>
          </form>
        ) : null}

        {mode === "move" ? (
          <form
            className="mt-4 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => rescheduleAction(item.id, when.date, when.time), () => setMode("view"));
            }}
          >
            <label className="text-[13px] text-slate">
              Date
              <input type="date" className="field mt-1" value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} />
            </label>
            <label className="text-[13px] text-slate">
              Time
              <input type="time" className="field mt-1" value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} />
            </label>
            <button type="submit" className="btn btn-ink" disabled={busy}>
              Save time
            </button>
            <button type="button" className="btn btn-text" onClick={() => setMode("view")}>
              Cancel
            </button>
          </form>
        ) : null}

        <ConsentLine tool={item.integrationId} payload={current} />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {mode === "edit" ? (
            <>
              <button type="button" className="btn btn-go" disabled={busy || problems.length > 0} onClick={() => run(() => approveAction(item.id, draft))}>
                {busy ? "Saving" : "Save and approve"}
              </button>
              {canClaude && (draft.kind === "post" || draft.kind === "message" || draft.kind === "email") ? (
                <button
                  type="button"
                  className="btn btn-quiet"
                  disabled={busy}
                  title="Claude only fixes spacing, typos and length. Your words stay."
                  onClick={() =>
                    run(async () => {
                      const res = await polishAction(item.id, draft);
                      if (res.payload) setDraft(res.payload);
                      return res;
                    })
                  }
                >
                  {busy ? "Polishing" : "Polish my words"}
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-text"
                disabled={busy}
                onClick={() => {
                  setDraft(item.payload);
                  setMode("view");
                  setError(null);
                }}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-go min-w-28"
                disabled={busy || problems.length > 0}
                title={problems.length ? "Fix the notes above first" : undefined}
                onClick={() => run(() => approveAction(item.id))}
              >
                {busy ? "Working" : "Approve"}
              </button>
              <button
                type="button"
                className="btn min-w-28 border border-stop/40 bg-white text-stop hover:bg-stop/5"
                disabled={busy}
                onClick={() => run(() => skipAction(item.id).then(() => ({ message: "Denied. It will not go out." })))}
              >
                Deny
              </button>
              <span className="mx-1 hidden h-6 w-px bg-rule sm:inline-block" aria-hidden="true" />
              <button
                type="button"
                className="btn btn-text"
                disabled={busy}
                onClick={() => {
                  setDraft(item.payload);
                  setMode("edit");
                }}
              >
                Edit
              </button>
              {item.payload.kind === "post" || item.payload.kind === "message" || item.payload.kind === "email" ? (
                <button
                  type="button"
                  className="btn btn-text"
                  disabled={busy}
                  title="Start from a blank box and write it in your own words."
                  onClick={() => {
                    const p = item.payload;
                    setDraft(p.kind === "email" ? { ...p, body: "" } : p.kind === "post" || p.kind === "message" ? { ...p, text: "" } : p);
                    setInfo(null);
                    setMode("edit");
                  }}
                >
                  Write it myself
                </button>
              ) : null}
              {canClaude ? (
                <button type="button" className="btn btn-text" disabled={busy} onClick={() => setMode("rewrite")}>
                  Ask Claude to rewrite
                </button>
              ) : null}
              <button type="button" className="btn btn-text" disabled={busy} onClick={() => setMode("move")}>
                Change time
              </button>
            </>
          )}
        </div>
        <CreativeButtons actionId={item.id} payload={item.payload} assets={item.assets} canCanva={canCanva} capcut={capcut} integrationId={item.integrationId} />
      </div>
    </li>
  );
}

/** Canva designs for visual posts, and CapCut scripts and caption files for clips. */
export function CreativeButtons({
  actionId,
  payload,
  assets,
  canCanva,
  capcut,
  integrationId,
}: {
  actionId: string;
  payload: ActionPayload;
  assets: ActionAsset[];
  canCanva: boolean;
  capcut: boolean;
  integrationId: IntegrationId;
}) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const visual = payload.kind === "clip" || (payload.kind === "post" && integrationId !== "x") || payload.kind === "listing" || payload.kind === "article" || payload.kind === "newsletter";
  const picture = assets.find((a) => a.type === "image");
  if (!visual && !picture) return null;
  const design = visual ? assets.find((a) => a.type === "canva") : undefined;

  const download = (name: string, text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px]">
      {picture ? (
        <a href={picture.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 font-medium underline underline-offset-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture.url} alt="" className="h-12 w-auto rounded border border-rule bg-white" />
          Goes out with this image
        </a>
      ) : null}
      {design ? (
        <a href={design.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">
          Open Canva design
        </a>
      ) : visual && canCanva ? (
        <button
          type="button"
          className="btn btn-text px-0"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const res = await canvaDesignAction(actionId);
              if (res.error) setError(res.error);
              else if (res.url) window.open(res.url, "_blank", "noopener");
            })
          }
        >
          {busy ? "Creating the design" : "Design it in Canva"}
        </button>
      ) : null}
      {payload.kind === "clip" ? (
        <>
          {capcut ? (
            <a href="https://www.capcut.com/editor" target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">
              Edit in CapCut
            </a>
          ) : null}
          <button type="button" className="btn btn-text px-0" onClick={() => download("captions.srt", clipToSrt(payload), "application/x-subrip")}>
            Caption file
          </button>
          <button type="button" className="btn btn-text px-0" onClick={() => navigator.clipboard.writeText(clipScript(payload)).catch(() => undefined)}>
            Copy script
          </button>
        </>
      ) : null}
      {error ? <span className="text-stop">{error}</span> : null}
    </div>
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

export function UnscheduleButton({ actionId }: { actionId: string }) {
  const [busy, start] = useTransition();
  return (
    <button type="button" className="btn btn-text" disabled={busy} onClick={() => start(async () => void (await unscheduleAction(actionId)))}>
      Pull back for review
    </button>
  );
}

export function CopyButton({ text, label = "Copy text" }: { text: string; label?: string }) {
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
      {copied ? "Copied" : label}
    </button>
  );
}

export function RunButton({ variant = "dawn", label = "Run the agent now" }: { variant?: "dawn" | "quiet"; label?: string }) {
  const [busy, start] = useTransition();
  const [result, setResult] = useState<{ summary: string; waiting: number; failed?: boolean } | null>(null);
  const [resting, setResting] = useState(false);
  const muted = variant === "dawn" ? "text-white/75" : "text-slate";

  const run = () =>
    start(async () => {
      try {
        setResult(await runAgentAction());
        // Short rest so a second click cannot start another run straight away.
        setResting(true);
        setTimeout(() => setResting(false), 15_000);
      } catch {
        setResult({ summary: "The run failed or timed out. Try again.", waiting: 0, failed: true });
      }
    });

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        disabled={busy || resting}
        onClick={run}
        className={variant === "dawn" ? "btn bg-dawn text-night hover:bg-[#f6c57c] disabled:opacity-70" : "btn btn-quiet disabled:opacity-60"}
      >
        {busy ? "Claude is drafting what is coming up" : resting ? "Done" : label}
      </button>
      {result && !busy ? (
        <p role="status" className={`text-[13px] ${result.failed ? "text-stop" : muted}`}>
          {result.summary}{" "}
          {result.waiting > 0 ? (
            <a href="/app" className="font-semibold underline underline-offset-4">
              Review {result.waiting} in the queue
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
