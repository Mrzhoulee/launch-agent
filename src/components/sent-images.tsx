"use client";

import { useState, useTransition } from "react";
import { removeImageAction } from "@/app/actions/launches";

export type SentImage = { groupId: string; previewId: string; launchName: string; description: string; when: string };

/** Images sent to Claude, newest first. Claude uses the newest one per launch. */
export function SentImages({ images }: { images: SentImage[] }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (images.length === 0) return null;
  const newest = new Set<string>();
  const seen = new Set<string>();
  for (const i of images) {
    if (!seen.has(i.launchName)) {
      seen.add(i.launchName);
      newest.add(i.groupId);
    }
  }

  return (
    <section aria-labelledby="sent-heading" className="mt-12">
      <h2 id="sent-heading" className="text-[20px] font-semibold tracking-tight">
        Images Claude is using
      </h2>
      <p className="mt-1 text-[14px] text-slate">Each launch uses its newest image. Remove one and its posts switch to the one before it.</p>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {images.map((i) => (
          <li key={i.groupId} className="rounded-[10px] border border-rule bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/media/${i.previewId}`} alt={i.description || `Image for ${i.launchName}`} className="aspect-video w-full rounded object-cover" />
            <p className="mt-2 text-[14px] font-semibold">{i.launchName}</p>
            <p className="text-[13px] text-slate">
              {newest.has(i.groupId) ? "In use. " : "Older. "}
              Sent {i.when}
            </p>
            {i.description ? <p className="mt-1 text-[13px] leading-relaxed text-slate">Claude sees: {i.description}</p> : null}
            <button
              type="button"
              className="mt-2 text-[13px] text-slate underline-offset-4 hover:text-stop hover:underline"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  const res = await removeImageAction(i.groupId);
                  setError(res.error ?? null);
                })
              }
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {error ? <p className="mt-2 text-[14px] text-stop">{error}</p> : null}
    </section>
  );
}
