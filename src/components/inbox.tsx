"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { checkInboxAction, dismissMessageAction, markSentAction, pasteMessageAction, redraftAction, sendReplyAction, setAutoReplyAction } from "@/app/actions/inbox";
import type { InboxStatus } from "@/lib/types";

export type InboxItem = {
  id: string;
  source: string;
  platform: string;
  manual: boolean;
  /** Where to reply, for messages from places Claude cannot reply in. */
  url?: string | null;
  fromName: string;
  fromAddress: string;
  subject: string;
  body: string;
  when: string;
  status: InboxStatus;
  reply: string;
  reason: string;
  error: string | null;
  launchName: string | null;
  limit: number;
};

export type SourceView = { source: string; name: string; connected: boolean; problem: string | null; autoReply: boolean; lastChecked: string | null };

const deny = "btn min-w-24 border border-stop/40 bg-white text-stop hover:bg-stop/5";

export function CheckNowButton() {
  const [busy, start] = useTransition();
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        className="btn btn-ink"
        disabled={busy}
        onClick={() =>
          start(async () => {
            try {
              const res = await checkInboxAction();
              setNote(res.error ? { text: res.error, error: true } : { text: res.message ?? "Checked." });
            } catch {
              setNote({ text: "Checking failed or timed out. Try again.", error: true });
            }
          })
        }
      >
        {busy ? "Claude is reading your messages" : "Check for new messages"}
      </button>
      {note && !busy ? <p className={`text-[13px] ${note.error ? "text-stop" : "text-slate"}`}>{note.text}</p> : null}
    </div>
  );
}

export function SourceCard({ s, isOwner }: { s: SourceView; isOwner: boolean }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="rounded-[10px] border border-rule bg-white px-4 py-3">
      <p className="text-[15px] font-semibold">{s.name}</p>
      {!s.connected ? (
        <p className="mt-1 text-[13px] text-slate">
          Not connected.{" "}
          <Link href="/app/tools" className="font-medium text-ink underline underline-offset-4">
            Connect it
          </Link>
        </p>
      ) : s.problem ? (
        <p className="mt-1 text-[13px] text-stop">
          {s.problem}{" "}
          <Link href="/app/tools" className="font-medium underline underline-offset-4">
            Tools
          </Link>
        </p>
      ) : (
        <p className="mt-1 text-[13px] text-go">Connected{s.lastChecked ? `. Checked ${s.lastChecked}` : ". Not checked yet"}.</p>
      )}
      {s.connected ? (
        <label className="mt-2 flex items-start gap-2 text-[13px]">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--color-ink)]"
            checked={s.autoReply}
            disabled={busy || !isOwner}
            onChange={(e) =>
              start(async () => {
                const res = await setAutoReplyAction(s.source, e.target.checked);
                setError(res.error ?? null);
              })
            }
          />
          <span>
            Claude replies on its own
            <span className="block text-slate">Sensitive messages always wait for you.</span>
          </span>
        </label>
      ) : null}
      {error ? <p className="mt-1 text-[13px] text-stop">{error}</p> : null}
    </li>
  );
}

export function InboxCard({ item }: { item: InboxItem }) {
  const [text, setText] = useState(item.reply);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(item.status === "failed" ? item.error : null);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const open = item.status === "drafted" || item.status === "needs_you" || item.status === "failed" || item.status === "new";
  const over = text.length > item.limit;

  const run = (fn: () => Promise<{ error?: string; message?: string }>) =>
    start(async () => {
      setError(null);
      setNote(null);
      try {
        const res = await fn();
        if (res.error) setError(res.error);
        else if (res.message) setNote(res.message);
      } catch {
        setError("That did not finish. Try again.");
      }
    });

  return (
    <li className={`mb-3 rounded-[10px] border bg-white px-4 py-4 sm:px-5 ${item.status === "needs_you" ? "border-[#e0b15c]" : "border-rule"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[15px] font-semibold">
          {item.fromName || item.fromAddress || "Someone"}
          {item.fromName && item.fromAddress ? <span className="ml-2 text-[13px] font-normal text-slate">{item.fromAddress}</span> : null}
        </p>
        <p className="text-[13px] text-slate">
          {item.platform} · {item.when}
          {item.launchName ? ` · ${item.launchName}` : ""}
        </p>
      </div>
      {item.subject ? <p className="mt-1 text-[14px] font-medium">{item.subject}</p> : null}
      <p className="mt-2 max-h-48 overflow-y-auto rounded-md bg-paper px-3 py-2 text-[14px] leading-relaxed whitespace-pre-line">{item.body}</p>

      {item.status === "needs_you" && item.reason ? (
        <p className="mt-3 text-[14px] text-[#8a5a12]">
          <span className="font-semibold">Claude left this for you:</span> {item.reason}
        </p>
      ) : null}

      {open ? (
        <div className="mt-3">
          <label htmlFor={`reply-${item.id}`} className="text-[13px] font-semibold text-slate">
            {item.reply ? "Claude's reply. Edit it if you like." : "Your reply"}
          </label>
          <textarea
            id={`reply-${item.id}`}
            className="field mt-1 min-h-28"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={item.status === "needs_you" ? "Write the reply, or ask Claude again." : ""}
          />
          <p className={`num mt-1 text-[12px] ${over ? "text-stop" : "text-slate"}`}>
            {text.length} of {item.limit} characters
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {item.manual ? (
              <>
                <button
                  type="button"
                  className="btn btn-go min-w-24"
                  disabled={!text.trim()}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(text);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1600);
                    } catch {
                      setError("Copy failed. Select the text and copy it.");
                    }
                  }}
                >
                  {copied ? "Copied" : "Copy reply"}
                </button>
                {item.url ? (
                  <a className="btn btn-quiet" href={item.url} target="_blank" rel="noopener noreferrer">
                    Open on {item.platform}
                  </a>
                ) : null}
                <button type="button" className="btn btn-quiet" disabled={busy || !text.trim()} onClick={() => run(() => markSentAction(item.id, text))}>
                  I sent it
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-go min-w-24" disabled={busy || !text.trim() || over} onClick={() => run(() => sendReplyAction(item.id, text))}>
                {busy ? "Sending" : "Approve and send"}
              </button>
            )}
            <button type="button" className={deny} disabled={busy} onClick={() => run(() => dismissMessageAction(item.id))}>
              Deny
            </button>
            <button type="button" className="btn btn-text" disabled={busy} onClick={() => run(redraftAction.bind(null, item.id))}>
              Ask Claude again
            </button>
          </div>
        </div>
      ) : item.status === "replied" ? (
        <div className="mt-3">
          <p className="text-[13px] font-semibold text-go">Replied</p>
          <p className="mt-1 text-[14px] leading-relaxed whitespace-pre-line">{item.reply}</p>
        </div>
      ) : (
        <p className="mt-3 text-[13px] text-slate">Skipped{item.reason ? `: ${item.reason}` : "."}</p>
      )}
      {note ? <p className="mt-2 text-[14px] text-go">{note}</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-[14px] text-stop">
          {error}
        </p>
      ) : null}
    </li>
  );
}

const PLATFORMS = ["Instagram", "TikTok", "Facebook", "X", "LinkedIn", "YouTube", "Reddit", "Product Hunt", "WhatsApp", "Other"];

export function PasteBox() {
  const [platform, setPlatform] = useState(PLATFORMS[0]!);
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="rounded-[10px] border border-rule bg-white px-4 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          try {
            const res = await pasteMessageAction({ platform, from, text });
            if (res.error) setError(res.error);
            else {
              setText("");
              setFrom("");
            }
          } catch {
            setError("That did not finish. Try again.");
          }
        });
      }}
    >
      <p className="text-[15px] font-semibold">Got a DM or comment somewhere else?</p>
      <p className="mt-1 text-[13px] leading-relaxed text-slate">
        Instagram, TikTok and Facebook do not let outside tools read DMs without their approval yet. Paste the message here and Claude writes the reply
        for you to copy.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-[13px] text-slate">
          Where it came from
          <select className="field mt-1" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            {PLATFORMS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="text-[13px] text-slate">
          From, optional
          <input className="field mt-1" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="@name" maxLength={120} />
        </label>
      </div>
      <label className="mt-2 block text-[13px] text-slate">
        The message
        <textarea className="field mt-1 min-h-24" value={text} onChange={(e) => setText(e.target.value)} required maxLength={6000} />
      </label>
      <button type="submit" className="btn btn-ink mt-3" disabled={busy || text.trim().length < 2}>
        {busy ? "Claude is writing a reply" : "Get a reply from Claude"}
      </button>
      {error ? <p className="mt-2 text-[14px] text-stop">{error}</p> : null}
    </form>
  );
}
