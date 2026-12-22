"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { refreshWarRoomAction, unwatchThreadAction, watchThreadAction } from "@/app/actions/growth";

/** Checks watched threads for new comments every two minutes while the war room is open. */
export function AutoRefresh({ launchId }: { launchId: string }) {
  const router = useRouter();
  const [status, setStatus] = useState("Checking for new comments every 2 minutes.");
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await refreshWarRoomAction(launchId);
        if (stop) return;
        if (res.error) setStatus(res.error);
        else {
          setStatus(
            `Checked ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${res.added ? `. ${res.added} new comment${res.added === 1 ? "" : "s"}.` : "."}`,
          );
          router.refresh();
        }
      } catch {
        // A dropped connection or a new deploy. Say so and try again on the next round.
        if (!stop) setStatus("Could not check just now. Trying again in 2 minutes.");
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 120_000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [launchId, router]);
  return (
    <p className="text-[13px] text-slate" role="status">
      {status}
    </p>
  );
}

export function WatchForm({ launchId }: { launchId: string }) {
  const [url, setUrl] = useState("");
  const [handle, setHandle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const hn = /news\.ycombinator\.com/i.test(url);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await watchThreadAction(launchId, url, handle);
          if (res.error) setError(res.error);
          else {
            setUrl("");
            setHandle("");
          }
        });
      }}
    >
      <label htmlFor="watch-url" className="text-[13px] text-slate">
        Link to watch: your Hacker News thread, Product Hunt page, Reddit post or X post
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input id="watch-url" className="field" type="url" required placeholder="https://news.ycombinator.com/item?id=..." value={url} onChange={(e) => setUrl(e.target.value)} />
        {hn ? (
          <input className="field sm:max-w-48" placeholder="Your HN username" aria-label="Your Hacker News username" value={handle} onChange={(e) => setHandle(e.target.value)} />
        ) : null}
        <button type="submit" className="btn btn-ink shrink-0" disabled={pending || !url.trim()}>
          {pending ? "Adding" : "Watch"}
        </button>
      </div>
      {error ? (
        <p className="text-[13px] text-stop" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function UnwatchButton({ launchId, threadId }: { launchId: string; threadId: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn btn-text" disabled={pending} onClick={() => start(async () => void (await unwatchThreadAction(launchId, threadId)))}>
      Remove
    </button>
  );
}
