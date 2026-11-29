"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { generatePrepKitAction, togglePrepAssetAction } from "@/app/actions/launches";
import type { PrepKit } from "@/lib/types";
import { CopyButton } from "./queue";

/** The launch prep kit: positioning, messages, FAQ, outreach targets and assets. */
export function PrepKitView({ launchId, kit, canClaude }: { launchId: string; kit: PrepKit | null; canClaude: boolean }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [assets, setAssets] = useState(kit?.assets ?? []);

  const write = () =>
    start(async () => {
      setError(null);
      try {
        const res = await generatePrepKitAction(launchId);
        if (res.error) setError(res.error);
      } catch {
        setError("Writing the kit failed or timed out. Try again.");
      }
    });

  const toggle = (id: string, done: boolean) => {
    setAssets((list) => list.map((a) => (a.id === id ? { ...a, done } : a)));
    start(async () => {
      const res = await togglePrepAssetAction(launchId, id, done);
      if (res.error) {
        setError(res.error);
        setAssets((list) => list.map((a) => (a.id === id ? { ...a, done: !done } : a)));
      }
    });
  };

  const writeButton = (label: string, quiet = false) => (
    <button type="button" onClick={write} disabled={busy} className={`btn ${quiet ? "btn-quiet" : "btn-ink"} self-start disabled:opacity-60`}>
      {busy ? "Claude is writing the kit" : label}
    </button>
  );

  if (!kit) {
    return (
      <div className="rounded-[10px] border border-rule bg-white px-6 py-8">
        <h2 className="text-[20px] font-semibold tracking-tight">Nothing written yet</h2>
        <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
          {canClaude
            ? "Claude reads your launch details and writes the kit in about a minute. You can edit anything after, and every draft uses it."
            : "Without an Anthropic API key you get a starter kit with placeholders to fill in. Add the key to have Claude write it for your launch."}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {writeButton("Write the prep kit")}
          {error ? <p role="alert" className="text-[14px] text-stop">{error}</p> : null}
        </div>
      </div>
    );
  }

  const ready = assets.filter((a) => a.done).length;
  const p = kit.positioning;

  return (
    <div className="space-y-12">
      <Section
        id="positioning"
        title="Positioning"
        hint="How you describe the launch everywhere. Use these word for word in bios, listings and the landing page."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Block label="One line" text={p.oneLiner} />
          <Block label="Tagline" text={p.tagline} />
          <Block label="Short description" text={p.shortDescription} />
          <Block label="Long description" text={p.longDescription} wide />
        </div>
      </Section>

      <Section id="messages" title="Key messages" hint="The points every post and email repeats, so people hear the same story everywhere." copy={kit.messages.map((m, i) => `${i + 1}. ${m}`).join("\n")}>
        <ol className="list-decimal space-y-2 pl-5 text-[15px] leading-relaxed">
          {kit.messages.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ol>
      </Section>

      <Section id="faq" title="Questions people will ask" hint="Have these ready for replies, comments and support on launch day." copy={kit.faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}>
        <dl className="divide-y divide-rule rounded-[10px] border border-rule bg-white">
          {kit.faq.map((f, i) => (
            <div key={i} className="px-5 py-4">
              <dt className="text-[15px] font-semibold">{f.q}</dt>
              <dd className="mt-1 text-[15px] leading-relaxed text-slate">{f.a}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        id="outreach"
        title="Who to reach out to"
        hint="Contact these people before launch day, so they are ready to try it and share it when you go live."
      >
        <ul className="grid gap-4 md:grid-cols-2">
          {kit.outreach.map((o, i) => (
            <li key={i} className="rounded-[10px] border border-rule bg-white px-5 py-4">
              <p className="text-[15px] font-semibold">{o.who}</p>
              <p className="mt-1 text-[14px] leading-relaxed">{o.why}</p>
              <p className="mt-2 text-[13px] text-slate">
                <span className="font-medium text-ink">Find them:</span> {o.where}
              </p>
              <p className="mt-1 text-[13px] text-slate">
                <span className="font-medium text-ink">Ask for:</span> {o.ask}
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[14px]">
          <Link href="/app/contacts" className="font-medium text-ink underline underline-offset-4">
            Add them to your outreach list
          </Link>{" "}
          <span className="text-slate">and Claude writes each one a personal email from the plan.</span>
        </p>
      </Section>

      <Section id="assets" title="Assets to prepare" hint={`What to have ready before launch morning. ${ready} of ${assets.length} ready.`}>
        <div className="h-1.5 overflow-hidden rounded-full bg-rule" aria-hidden="true">
          <div className="h-full bg-go transition-[width]" style={{ width: `${assets.length ? (ready / assets.length) * 100 : 0}%` }} />
        </div>
        <ul className="mt-4 space-y-1">
          {assets.map((a) => (
            <li key={a.id}>
              <label className="flex cursor-pointer items-start gap-3 py-1.5">
                <input type="checkbox" checked={a.done} onChange={(e) => toggle(a.id, e.target.checked)} className="mt-1 size-4 accent-[var(--color-go)]" />
                <span>
                  <span className={`text-[15px] ${a.done ? "text-slate line-through" : ""}`}>{a.item}</span>
                  <span className="block text-[13px] text-slate">{a.spec}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[14px] text-slate">
          Make the images in{" "}
          <Link href="/app/studio" className="font-medium text-ink underline underline-offset-4">
            Post images
          </Link>
          .
        </p>
      </Section>

      <div className="flex flex-col gap-2 border-t border-rule pt-6">
        <p className="text-[13px] text-slate">
          Written by {kit.by === "claude" ? "Claude" : "the starter playbook"}. Changed the launch details? Rewrite it. Ticked assets stay ticked.
        </p>
        {writeButton(kit.by === "claude" ? "Rewrite with Claude" : canClaude ? "Write it with Claude" : "Rewrite", true)}
        {error ? <p role="alert" className="text-[14px] text-stop">{error}</p> : null}
      </div>
    </div>
  );
}

function Section({ id, title, hint, copy, children }: { id: string; title: string; hint: string; copy?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={`${id}-heading`} className="text-[20px] font-semibold tracking-tight">
          {title}
        </h2>
        {copy ? <CopyButton text={copy} label="Copy all" /> : null}
      </div>
      <p className="mt-1 max-w-[64ch] text-[14px] leading-relaxed text-slate">{hint}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Block({ label, text, wide }: { label: string; text: string; wide?: boolean }) {
  return (
    <div className={`flex flex-col gap-3 rounded-[10px] border border-rule bg-white px-5 py-4 ${wide ? "md:col-span-2" : ""}`}>
      <p className="text-[13px] font-semibold text-slate">{label}</p>
      <p className="text-[15px] leading-relaxed whitespace-pre-line">{text}</p>
      <CopyButton text={text} label="Copy" />
    </div>
  );
}
