"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { scanAction } from "@/app/actions/scan";

/** The free product scan on the homepage: paste a link, get the report on its own page. */
export function ScanForm() {
  const router = useRouter();
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    setError(null);
    start(async () => {
      try {
        const res = await scanAction(link);
        if (res.error || !res.id) setError(res.error ?? "The scan failed. Try again in a moment.");
        else router.push(`/scan/${res.id}`);
      } catch {
        setError("The scan failed or timed out. Try again in a moment.");
      }
    });
  };

  return (
    <form onSubmit={submit} className="w-full">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="scan-link" className="sr-only">
          Your product link
        </label>
        <input
          id="scan-link"
          type="text"
          inputMode="url"
          autoComplete="url"
          required
          disabled={busy}
          placeholder="yourproduct.com"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          maxLength={2000}
          className="min-h-14 flex-1 rounded-full border border-mist/25 bg-void/70 px-6 text-[16px] text-mist placeholder:text-mist/40 focus:border-dawn focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !link.trim()}
          className="inline-flex min-h-14 items-center justify-center rounded-full bg-dawn px-7 text-[16px] font-semibold text-void transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {busy ? "Scanning…" : "Scan my product"}
        </button>
      </div>
      <div aria-live="polite" className="mt-3 min-h-6 text-[14px]">
        {busy ? <p className="text-mist/75">Claude is reading your page and scoring it. This takes about 30 seconds.</p> : null}
        {error ? (
          <p role="alert" className="text-[#f2a08c]">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
