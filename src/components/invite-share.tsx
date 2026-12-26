"use client";

import { useState } from "react";
import { claimShareBonusAction } from "@/app/actions/billing";

/** The invite link with copy and share buttons. Posting on X gives a one time bonus. */
export function InviteShare({ link, welcomeBonus, shareBonus, sharedOnX }: { link: string; welcomeBonus: number; shareBonus: number; sharedOnX: boolean }) {
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const pitch = "I run my launches with Ignita. Paste your product link and Claude plans the whole launch, drafts every post and email, and sends them when you approve.";
  const xText = `${pitch} Sign up with my link and get ${welcomeBonus} extra Claude actions: ${link}`;
  const xUrl = `https://x.com/intent/post?text=${encodeURIComponent(xText)}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${pitch} Try it with my link, you get ${welcomeBonus} extra Claude actions: ${link}`)}`;
  const mailUrl = `mailto:?subject=${encodeURIComponent("Try Ignita for your next launch")}&body=${encodeURIComponent(
    `${pitch}\n\nSign up with my link and you get ${welcomeBonus} extra Claude actions:\n${link}`,
  )}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setNote("Copy the link by hand: your browser blocked copying.");
    }
  }

  async function sharedX() {
    if (sharedOnX) return;
    const res = await claimShareBonusAction();
    if (res.message) setNote(res.message);
  }

  return (
    <div className="rounded-[10px] border border-rule bg-white px-5 py-5">
      <label className="block text-[13px] text-slate" htmlFor="invite-link">
        Your invite link
      </label>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row">
        <input id="invite-link" className="field font-mono text-[14px]" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-ink" onClick={copy}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <a className="btn btn-quiet" href={xUrl} target="_blank" rel="noopener noreferrer" onClick={sharedX}>
          Post on X{sharedOnX ? "" : ` (+${shareBonus})`}
        </a>
        <a className="btn btn-quiet" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
          Send on WhatsApp
        </a>
        <a className="btn btn-quiet" href={mailUrl}>
          Send by email
        </a>
      </div>
      {note ? <p className="mt-3 text-[13px] text-slate" role="status">{note}</p> : null}
    </div>
  );
}
