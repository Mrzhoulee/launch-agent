"use client";

import { useState, useTransition } from "react";
import { addTeardownIdeaAction, runTeardownAction } from "@/app/actions/growth";

export type TeardownView = {
  id: string;
  url: string;
  title: string;
  when: string;
  summary: string;
  worked: string[];
  borrow: string[];
  gaps: string[];
  ideas: Array<{ title: string; tool: string; when: string; brief: string; added: boolean }>;
};

export function TeardownForm({ launchId }: { launchId: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="rounded-[10px] border border-rule bg-white px-5 py-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await runTeardownAction(launchId, url);
          if (res.error) setError(res.error);
          else setUrl("");
        });
      }}
    >
      <label htmlFor="teardown-url" className="block text-[13px] text-slate">
        A competitor&apos;s launch: their Product Hunt page, launch post on X, Hacker News thread or landing page
      </label>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row">
        <input
          id="teardown-url"
          className="field"
          type="url"
          required
          placeholder="https://www.producthunt.com/products/..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button type="submit" className="btn btn-ink min-w-40" disabled={pending || !url.trim()}>
          {pending ? "Claude is reading it" : "Tear it down"}
        </button>
      </div>
      <p className="mt-2 text-[12px] text-slate">Uses one Claude action. Takes about a minute.</p>
      {error ? (
        <p className="mt-2 text-[13px] text-stop" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function TeardownCard({ launchId, t }: { launchId: string; t: TeardownView }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [added, setAdded] = useState<Set<number>>(() => new Set(t.ideas.flatMap((i, n) => (i.added ? [n] : []))));
  const [error, setError] = useState<string | null>(null);

  async function add(n: number) {
    setBusy(n);
    setError(null);
    const res = await addTeardownIdeaAction(launchId, t.id, n);
    setBusy(null);
    if (res.error) setError(res.error);
    else setAdded((prev) => new Set(prev).add(n));
  }

  return (
    <article className="rounded-[10px] border border-rule bg-white px-5 py-5">
      <p className="text-[13px] text-slate">{t.when}</p>
      <h3 className="mt-1 text-[18px] font-semibold leading-snug">
        <a href={t.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          {t.title}
        </a>
      </h3>
      <p className="mt-2 text-[15px] leading-relaxed">{t.summary}</p>
      <div className="mt-4 grid gap-5 md:grid-cols-3">
        <List title="What worked" items={t.worked} />
        <List title="Borrow for your launch" items={t.borrow} />
        <List title="What they missed" items={t.gaps} />
      </div>
      {t.ideas.length ? (
        <div className="mt-5">
          <h4 className="text-[14px] font-semibold">Add to your plan</h4>
          <ul className="mt-2 grid gap-2">
            {t.ideas.map((idea, n) => (
              <li key={n} className="flex flex-col gap-2 rounded-md border border-rule px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                <span className="text-[14px] leading-relaxed">
                  <span className="font-semibold">{idea.title}</span>
                  <span className="text-slate">
                    {" "}
                    · {idea.tool}, {idea.when}
                  </span>
                  <span className="mt-1 block text-slate">{idea.brief}</span>
                </span>
                <button type="button" className="btn btn-quiet shrink-0" disabled={busy !== null || added.has(n)} onClick={() => add(n)}>
                  {added.has(n) ? "Added" : busy === n ? "Adding" : "Add to plan"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? (
        <p className="mt-3 text-[13px] text-stop" role="alert">
          {error}
        </p>
      ) : null}
    </article>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="text-[14px] font-semibold">{title}</h4>
      <ul className="mt-2 space-y-1.5 text-[14px] leading-relaxed text-slate">
        {items.map((it, i) => (
          <li key={i} className="ml-4 list-disc">
            {it}
          </li>
        ))}
      </ul>
    </div>
  );
}
