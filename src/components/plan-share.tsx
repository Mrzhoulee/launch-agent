"use client";

import { useState, useTransition } from "react";
import { setPlanPublicAction } from "@/app/actions/launches";

/** Who can see the plan: private by default, or public to anyone with the link. */
export function PlanShare({ launchId, url: initialUrl }: { launchId: string; url: string | null }) {
  const [url, setUrl] = useState(initialUrl);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const on = url !== null;

  function toggle() {
    if (on && !window.confirm("Make this plan private? The link you shared will stop working for good.")) return;
    start(async () => {
      setError(null);
      try {
        const res = await setPlanPublicAction(launchId, !on);
        if (res.error) setError(res.error);
        else setUrl(res.url ?? null);
      } catch {
        setError("That did not save. Try again.");
      }
    });
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Your browser blocked copying. Select the link and copy it by hand.");
    }
  }

  return (
    <section aria-labelledby="share-heading" className="mt-8 rounded-[10px] border border-rule bg-white px-5 py-4">
      <div className="flex items-center justify-between gap-5">
        <div className="min-w-0">
          <h2 id="share-heading" className="text-[16px] font-semibold">
            {on ? "This plan is public" : "This plan is private"}
          </h2>
          <p id="share-hint" className="mt-0.5 max-w-[66ch] text-[14px] leading-relaxed text-slate">
            {on
              ? "Anyone with the link can read the plan, goal and to-dos. Contacts, drafts and results stay private."
              : "Only your team can see it. Make it public to share the plan with a link."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Make this plan public"
          aria-describedby="share-hint"
          disabled={pending}
          onClick={toggle}
          className={`relative h-7 w-12 flex-none rounded-full transition-colors disabled:opacity-50 ${on ? "bg-go" : "bg-slate/40"}`}
        >
          <span aria-hidden="true" className={`absolute top-1 left-1 size-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
        </button>
      </div>
      {url ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input className="field font-mono text-[14px]" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Public plan link" />
          <button type="button" className="btn btn-ink" onClick={copy}>
            {copied ? "Copied" : "Copy link"}
          </button>
          <a className="btn btn-quiet" href={url} target="_blank" rel="noopener noreferrer">
            Open page
          </a>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-[14px] text-stop">
          {error}
        </p>
      ) : null}
    </section>
  );
}
