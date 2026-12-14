"use client";

import { useState } from "react";
import { agentPrompt } from "@/lib/agent-prompt";

/** The setup prompt in a box with a copy button, for founders who would rather have Claude walk them through Ignita. */
export function CopyPrompt({ origin, className }: { origin: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const prompt = agentPrompt(origin);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard blocked: select the text so it can be copied by hand.
      const text = document.getElementById("setup-prompt");
      if (text) window.getSelection()?.selectAllChildren(text);
    }
  }

  return (
    <div className={`rounded-[22px] border border-white/15 bg-[rgb(10_11_20/0.72)] text-left shadow-[0_40px_90px_-30px_rgb(0_0_0/0.9),0_0_80px_-30px_rgb(242_181_98/0.35)] backdrop-blur-[14px] ${className ?? ""}`}>
      <div className="flex items-center justify-between gap-4 border-b border-white/10 py-3 pr-3 pl-5">
        <p className="flex items-center gap-2.5 text-[15px] font-semibold text-mist">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="var(--color-dawn)" className="flex-none">
            <path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z" />
          </svg>
          <span>
            Set it up with Claude<span className="hidden font-normal text-mist/65 sm:inline">: paste this in and it walks you through</span>
          </span>
        </p>
        <button
          type="button"
          onClick={copy}
          className="inline-flex min-h-11 flex-none items-center gap-2 rounded-full bg-mist px-5 text-[15px] font-semibold text-void transition-colors hover:bg-white"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            {copied ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M9 9h10v10H9zM5 15V5h10" />}
          </svg>
          {copied ? "Copied" : "Copy prompt"}
        </button>
      </div>
      <p id="setup-prompt" className="rounded-b-[22px] bg-white/[0.03] px-5 py-4 text-[15.5px] leading-[1.65] text-mist/90 select-all">
        {prompt}
      </p>
      <p role="status" className="sr-only">
        {copied ? "Setup prompt copied" : ""}
      </p>
    </div>
  );
}
