"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { analyzeProductAction, setLaunchLinkAction } from "@/app/actions/launches";
import type { ProductBrief } from "@/lib/types";

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** What Claude learned from the product page. Reads the page on its own the first time. */
export function ProductBriefPanel({ launchId, link, brief }: { launchId: string; link: string; brief: ProductBrief | null }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draftLink, setDraftLink] = useState(link);
  const asked = useRef(false);

  const read = () =>
    start(async () => {
      setError(null);
      try {
        const res = await analyzeProductAction(launchId);
        if (res.error) setError(res.error);
        else router.refresh();
      } catch {
        setError("Reading the page failed or timed out. Try again.");
      }
    });

  // First visit after creating the launch: read the page right away.
  useEffect(() => {
    if (link && !brief && !asked.current) {
      asked.current = true;
      read();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link, brief]);

  const saveLink = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      try {
        const res = await setLaunchLinkAction(launchId, draftLink);
        if (res.error) setError(res.error);
        else router.refresh();
      } catch {
        setError("Saving the link failed. Try again.");
      }
    });
  };

  return (
    <section aria-labelledby="brief-heading" className="mt-8 rounded-[10px] border border-rule bg-white px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="brief-heading" className="text-[20px] font-semibold tracking-tight">
          What Claude knows about your product
        </h2>
        {brief && !busy ? (
          <button type="button" className="btn btn-text px-0" onClick={read}>
            Read the page again
          </button>
        ) : null}
      </div>

      {busy ? (
        <p role="status" className="mt-3 text-[15px] text-slate">
          Claude is reading {host(draftLink || link)}. This takes about 20 seconds.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-[14px] text-stop">
          {error}
        </p>
      ) : null}

      {!busy && brief ? (
        <div className="mt-3">
          <p className="max-w-[70ch] text-[15px] leading-relaxed">{brief.summary}</p>
          <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <Fact label="What it does" value={brief.whatItDoes} />
            <Fact label="Who it is for" value={brief.whoItsFor} />
            <Fact label="Pricing" value={brief.pricing || "Not on the page"} />
            <Fact label="The page asks visitors to" value={brief.callToAction || "Not clear on the page"} />
          </dl>
          {brief.features.length ? (
            <div className="mt-4">
              <p className="text-[13px] font-semibold text-slate">Features on the page</p>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {brief.features.map((f, i) => (
                  <li key={i} className="rounded-full border border-rule px-2.5 py-0.5 text-[13px]">
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {brief.gaps.length || brief.thin ? (
            <div className="mt-4 rounded-md bg-dawn/15 px-4 py-3">
              <p className="text-[14px] font-semibold">Not clear on your page</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[14px] leading-relaxed">
                {brief.thin ? <li>The page has very little text Claude can read. It may load its content with JavaScript.</li> : null}
                {brief.gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
              <p className="mt-2 text-[13px] text-slate">Fix these on the page before launch, so posts can link to answers.</p>
            </div>
          ) : null}
          <p className="mt-4 text-[13px] text-slate">
            Read from{" "}
            <a href={brief.url} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-4">
              {host(brief.url)}
            </a>
            . Every post, email and prep kit Claude writes for this launch uses it.
          </p>
        </div>
      ) : null}

      {!busy && !brief && !link ? (
        <form onSubmit={saveLink} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="product-link" className="sr-only">
            Product page link
          </label>
          <input
            id="product-link"
            type="url"
            required
            className="field sm:max-w-md"
            placeholder="https://yourproduct.com"
            value={draftLink}
            onChange={(e) => setDraftLink(e.target.value)}
          />
          <button type="submit" className="btn btn-ink">
            Save and read the page
          </button>
        </form>
      ) : null}
      {!busy && !brief && !link ? (
        <p className="mt-2 text-[13px] text-slate">Add your product page so Claude can learn the product. Every post links to it.</p>
      ) : null}
      {!busy && !brief && link && error ? (
        <button type="button" className="btn btn-quiet mt-3" onClick={read}>
          Try again
        </button>
      ) : null}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[13px] font-semibold text-slate">{label}</dt>
      <dd className="mt-0.5 text-[15px] leading-relaxed">{value}</dd>
    </div>
  );
}
