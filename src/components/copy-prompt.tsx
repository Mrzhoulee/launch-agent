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
    <div className={`rounded-[14px] border border-line bg-ground text-left ${className ?? ""}`}>
      <div className="flex items-center justify-between gap-4 border-b border-line py-2 pr-2 pl-5">
        <p className="text-[15.5px] leading-tight font-semibold">Set it up with Claude</p>
        <button type="button" onClick={copy} className="tap inline-flex h-11 flex-none items-center gap-2 rounded-[8px] bg-paper px-4 text-[15px] font-semibold text-night hover:bg-white">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            {copied ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M9 9h10v10H9zM5 15V5h10" />}
          </svg>
          {copied ? "Copied" : "Copy prompt"}
        </button>
      </div>
      <p id="setup-prompt" className="px-5 py-4 text-[15px] leading-[1.6] text-muted select-all">
        {prompt}
      </p>
      <p role="status" className="sr-only">
        {copied ? "Setup prompt copied" : ""}
      </p>
    </div>
  );
}
