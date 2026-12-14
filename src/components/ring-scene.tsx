"use client";

import { useEffect, useRef } from "react";
import { blendLooks, LOOKS, RingPainter, type LookName } from "./ring-engine";

/**
 * The lobby's 3D ring. Without a look it fills the window and follows the page: each section with a
 * data-scene attribute has its own look, and the ring morphs between them as you scroll.
 * With a look it fills its parent and holds that look.
 */
export function RingScene({ look }: { look?: LookName }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const painter = new RingPainter(cv);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const t0 = performance.now();
    let raf = 0;
    let last = 0;
    let cur: number[] | null = null;
    let stillKey = "";
    let mx = 0, my = 0, pmx = 0, pmy = 0;
    let dprCap = 2;
    let cost = 0;

    const onMove = (e: PointerEvent) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    const sections = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-scene]"), (el) => {
        const r = el.getBoundingClientRect();
        return { name: el.dataset.scene ?? "", top: r.top, height: r.height };
      });

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const still = reduce.matches;
      const target = look ? [...LOOKS[look]] : blendLooks(sections(), window.innerHeight);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016;
      last = now;
      if (still) {
        const key = `${target.join(",")}|${cv.clientWidth}x${cv.clientHeight}`;
        if (key === stillKey) return;
        stillKey = key;
      }
      if (!cur || still) cur = target;
      else {
        const k = 1 - Math.exp(-dt * 4.5);
        cur = cur.map((v, i) => v + ((target[i] ?? v) - v) * k);
      }
      const km = 1 - Math.exp(-dt * 3);
      pmx += (mx - pmx) * km;
      pmy += (my - pmy) * km;
      const start = performance.now();
      try {
        painter.paint(cur, still ? 2 : (now - t0) / 1000, still ? 0 : pmx, still ? 0 : pmy, Math.min(dprCap, window.devicePixelRatio || 1));
      } catch {
        // A bad frame never stops the page.
      }
      // On a slow machine, draw at 1x.
      cost = cost * 0.95 + (performance.now() - start) * 0.05;
      if (cost > 14 && dprCap > 1) dprCap = 1;
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, [look]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className={
        look
          ? "pointer-events-none absolute inset-0 size-full"
          : "pointer-events-none fixed inset-x-0 top-0 h-[min(100vh,1600px)] w-full"
      }
    />
  );
}
