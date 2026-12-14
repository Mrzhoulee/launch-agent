"use client";

import { useState } from "react";
import { agentPrompt } from "@/lib/agent-prompt";

/** Copies the setup prompt, for founders who would rather have Claude walk them through Ignita. */
export function CopyPrompt({ className }: { className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const prompt = () => agentPrompt(window.location.origin);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt());
      setState("copied");
      setTimeout(() => setState("idle"), 2500);
    } catch {
      setState("failed");
    }
  }

  return (
    <div className={className}>
      <div className="flex w-full items-center gap-3 rounded-[24px] border border-white/15 bg-void/60 py-1.5 pr-1.5 pl-4 text-left backdrop-blur-[12px]">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="var(--color-dawn)" className="flex-none">
          <path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z" />
        </svg>
        <p className="min-w-0 flex-1 py-1 text-[13.5px] leading-snug text-mist/75">
          <span className="font-semibold text-mist">Using Claude?</span> Paste our setup prompt and it walks you through.
        </p>
        <button
          type="button"
          onClick={copy}
          className="inline-flex min-h-10 flex-none items-center gap-2 rounded-full border border-mist/25 bg-mist/10 px-4 text-[13.5px] font-semibold text-mist transition-colors hover:bg-mist/20"
        >
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {state === "copied" ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M9 9h10v10H9zM5 15V5h10" />}
          </svg>
          {state === "copied" ? "Copied" : "Copy prompt"}
        </button>
      </div>
      <p role="status" className="sr-only">
        {state === "copied" ? "Setup prompt copied" : ""}
      </p>
      {state === "failed" ? (
        <textarea
          readOnly
          aria-label="Setup prompt"
          value={prompt()}
          onFocus={(e) => e.currentTarget.select()}
          className="mt-2 h-24 w-full rounded-xl border border-white/15 bg-void/80 p-3 text-[13px] text-mist"
        />
      ) : null}
    </div>
  );
}
