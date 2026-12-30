"use client";

import { useEffect, useRef, useState } from "react";
import { coil } from "../coil";
import type { MadePost } from "./made";

/** The rest of the week's posts, standing on the coil. Pick one to read what goes with the picture. */
export function MadeRow({ posts }: { posts: MadePost[] }) {
  const [at, setAt] = useState(Math.floor(posts.length / 2));
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const rail = useRef<HTMLDivElement>(null);
  /** Until when a slide of the row was asked for by a tap or a key, and so picks nothing. */
  const sliding = useRef(0);
  const post = posts[at]!;

  useEffect(() => {
    coil.under = tabs.current[at] ?? null;
    return () => {
      coil.under = null;
    };
  }, [at]);

  // On a phone the row slides under your finger, and the post in the middle is the one you read.
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    el.scrollLeft = middle(el, tabs.current[Math.floor(posts.length / 2)]);
    const onSlide = () => {
      if (performance.now() < sliding.current || el.scrollWidth <= el.clientWidth) return;
      const gap = (tab: HTMLButtonElement | null) => (tab ? Math.abs(middle(el, tab) - el.scrollLeft) : Infinity);
      setAt(tabs.current.reduce((best, tab, i) => (gap(tab) < gap(tabs.current[best]!) ? i : best), 0));
    };
    el.addEventListener("scroll", onSlide, { passive: true });
    return () => el.removeEventListener("scroll", onSlide);
  }, [posts.length]);

  const choose = (i: number) => {
    setAt(i);
    const el = rail.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    sliding.current = performance.now() + 700;
    el.scrollTo({ left: middle(el, tabs.current[i]), behavior: "smooth" });
  };

  const onKey = (e: React.KeyboardEvent) => {
    const last = posts.length - 1;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = to < 0 ? last : to > last ? 0 : to;
    choose(next);
    tabs.current[next]?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className="made mt-[clamp(20px,4vh,44px)]">
        <div data-coil aria-hidden="true" className="made-belt" />
        <div ref={rail} className="made-scroll">
          <div role="tablist" aria-label="Posts for the rest of the week" onKeyDown={onKey} className="made-row">
            {posts.map((p, i) => (
              <button
                key={p.id}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`made-${p.id}`}
                aria-selected={i === at}
                aria-controls="made-post"
                tabIndex={i === at ? 0 : -1}
                onPointerEnter={(e) => e.pointerType === "mouse" && setAt(i)}
                onClick={() => choose(i)}
                className="made-tab"
                style={{ "--w": p.art.width, "--i": i } as React.CSSProperties}
              >
                <span className="made-window">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.art.src} width={p.art.width} height={p.art.height} alt={p.alt} />
                </span>
                <span className="made-label">
                  <b className="block text-[17px] font-bold">{p.name}</b>
                  {p.when}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div role="tabpanel" id="made-post" aria-labelledby={`made-${post.id}`} className="shell mt-8 grid min-h-[290px] content-start gap-x-16 gap-y-4 border-t border-line pt-6 sm:min-h-[200px] lg:min-h-[132px] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <p className="text-[16px] leading-[1.5] text-muted">
          <b className="block text-[18px] font-bold text-fg">
            {post.name}, {post.when}
          </b>
          {post.how}
        </p>
        <p className="max-w-[56ch] text-[clamp(18px,1.55vw,21px)] leading-[1.46]">{post.text}</p>
      </div>
    </>
  );
}

/** How far the row has to slide to put this tab in the middle. */
function middle(rail: HTMLElement, tab: HTMLElement | null | undefined): number {
  return tab ? tab.offsetLeft + tab.offsetWidth / 2 - rail.clientWidth / 2 : 0;
}
