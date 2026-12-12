"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { setRecapAction } from "@/app/actions/launches";

/** Turns a launch's public recap page on or off, and shares it. */
export function RecapShare({
  launchId,
  url: initialUrl,
  unlocked,
  lockedText,
  headline,
}: {
  launchId: string;
  url: string | null;
  unlocked: boolean;
  lockedText: string;
  headline: string;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  function toggle(on: boolean) {
    start(async () => {
      const res = await setRecapAction(launchId, on);
      if (res.error) setNote(res.error);
      else {
        setUrl(on ? (res.url ?? null) : null);
        setNote(null);
      }
    });
  }

  async function copy() {
    if (!url) return;
    await navigator.clipboard.writeText(url).catch(() => setNote("Copy the link by hand: your browser blocked copying."));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const xUrl = url ? `https://x.com/intent/post?text=${encodeURIComponent(`${headline} ${url}`)}` : "";

  return (
    <section aria-labelledby="recap-heading" className="rounded-[10px] border border-rule bg-white px-5 py-5">
      <h2 id="recap-heading" className="text-[18px] font-semibold">
        Share your results
      </h2>
      {!unlocked ? (
        <p className="mt-2 text-[15px] leading-relaxed text-slate">
          {lockedText}{" "}
          <Link href="/app/invite" className="font-medium text-ink underline underline-offset-4">
            Invite founders
          </Link>
        </p>
      ) : url ? (
        <>
          <p className="mt-2 text-[15px] leading-relaxed text-slate">Anyone with this link sees your launch numbers. Contacts and drafts stay private.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input className="field font-mono text-[14px]" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Recap link" />
            <button type="button" className="btn btn-ink" onClick={copy}>
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a className="btn btn-quiet" href={xUrl} target="_blank" rel="noopener noreferrer">
              Post results on X
            </a>
            <a className="btn btn-quiet" href={url} target="_blank" rel="noopener noreferrer">
              Open page
            </a>
            <button type="button" className="btn btn-text" disabled={pending} onClick={() => toggle(false)}>
              Turn off
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-[15px] leading-relaxed text-slate">
            Make a public page with your launch numbers to post on X or send to your team. Contacts and drafts stay private.
          </p>
          <button type="button" className="btn btn-ink mt-3" disabled={pending} onClick={() => toggle(true)}>
            Make a recap page
          </button>
        </>
      )}
      {note ? (
        <p className="mt-3 text-[13px] text-slate" role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}
