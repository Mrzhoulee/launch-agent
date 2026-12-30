"use client";

import { useEffect, useRef } from "react";
import { coil, nightGone, pulse } from "./coil";
import { between, type Box, isLook, LOOKS, type LookName, mixPose, type Pose, resolve, RingPainter, sunOn, type Zone } from "./ring-engine";

/**
 * The coil behind the page. Without a look it fills the window and follows the page: each section with a data-scene
 * attribute has its own pose, and the coil moves between them as you scroll. A section can hold the place for it with
 * a data-coil element, and [data-day] marks the parts of the page that are on paper. With a look it fills its parent
 * and holds that pose, on the parent's data-coil element when there is one.
 */
export function RingScene({ look, loops }: { look?: LookName; loops?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const painter = new RingPainter(cv, loops);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;
    const scenes = look ? [] : Array.from(document.querySelectorAll<HTMLElement>("[data-scene]")).filter((el) => isLook(el.dataset.scene ?? ""));
    const days = look ? [] : Array.from(document.querySelectorAll<HTMLElement>("[data-day]"));
    // A section's own place first, then one it shares. A phone and a computer can each have theirs.
    const places = new Map(scenes.map((el) => [el, [el.querySelector<HTMLElement>("[data-coil]"), document.getElementById(el.dataset.coilAt ?? "")].filter((p) => p !== null)]));
    const own = look ? Array.from(cv.parentElement?.querySelectorAll<HTMLElement>("[data-coil]") ?? []) : [];
    const onEdge = (el: HTMLElement) => places.get(el)?.[0]?.dataset.coil === "edge";
    const onPaper = new Set(scenes.filter((el) => el.closest("[data-day]") && !onEdge(el)));
    const t0 = performance.now();
    let raf = 0;
    let last = 0;
    let cur: Pose | null = null;
    let stillKey = "";
    const pointer = { x: 0, y: 0, on: 0, mx: 0, my: 0 };
    let goal = { on: 0, mx: 0, my: 0 };
    let sharp = 2;
    let pace = 1 / 60;
    let paced = 0;

    const onMove = (e: PointerEvent) => {
      const box = cv.getBoundingClientRect();
      pointer.x = e.clientX - box.left;
      pointer.y = e.clientY - box.top;
      goal = { on: 1, mx: e.clientX / window.innerWidth - 0.5, my: e.clientY / window.innerHeight - 0.5 };
    };
    const onLeave = () => {
      goal = { ...goal, on: 0 };
    };
    // A finger that lifts takes its heat with it. A mouse stays.
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") onLeave();
    };
    // Pointing at a main button sends a pulse along the wire.
    let spark: Element | null = null;
    const onOver = (e: PointerEvent) => {
      const at = e.target instanceof Element ? e.target.closest("[data-spark]") : null;
      if (at && at !== spark) pulse();
      spark = at;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onLeave, { passive: true });
    document.addEventListener("pointerover", onOver, { passive: true });
    root.addEventListener("pointerleave", onLeave);
    pulse();

    // Loops are only held while the tools are on screen, so a tap there does not follow the reader down the page.
    let pins: ReadonlySet<number> = coil.pins;
    let making = false;
    const none: ReadonlySet<number> = new Set();

    /** The pose for this scroll position, in pixels. */
    const target = (W: number, H: number): Pose => {
      if (look) return resolve(LOOKS[look], W, H, own.map((el) => boxOf(el, cv)).find((b) => b !== null));
      const now = between(
        scenes.map((el) => {
          const r = el.getBoundingClientRect();
          // The sunrise belongs to the top edge of its section, where night meets day.
          return { el, name: el.dataset.scene as LookName, top: r.top, height: onEdge(el) ? 0 : r.height };
        }),
        H,
      );
      if (!now) return resolve(LOOKS.hero, W, H);
      pins = now.a.name === "tools" || now.b.name === "tools" ? coil.pins : none;
      making = now.a.name === "make" || now.b.name === "make";
      const pose = ({ el, name, top, height }: typeof now.a) => {
        const box = places.get(el)?.map((p) => boxOf(p)).find((b) => b !== null);
        const p = resolve(LOOKS[name], W, H, box);
        // Below a computer's width there is no room beside the text, so the coil only shows where a place is kept for it.
        if (!box && W < 1024 && name !== "night") p.show = 0;
        // The hour hand: 10 o'clock is a third of the way round from the bottom, and the night is one full turn.
        if (name === "night") p.handAt = (1 / 3 + nightGone(top, height, H)) % 1;
        return p;
      };
      const a = pose(now.a);
      if (now.f === 0 || now.a === now.b) return a;
      const b = pose(now.b);
      if (!a.hand) a.handAt = b.handAt;
      if (!b.hand) b.handAt = a.handAt;
      // The sun leaves with its horizon and takes the coil along. The coil comes back at its next place.
      if (onEdge(now.a.el)) {
        const p = now.f < 0.5 ? a : b;
        p.show *= Math.abs(1 - 2 * now.f);
        return p;
      }
      const p = mixPose(a, b, now.f);
      // Where the coil crosses text on its way, it goes faint until it arrives.
      const crossing = (el: HTMLElement) => onPaper.has(el) || (W < 1024 && el.dataset.scene !== "night" && !onEdge(el));
      if (crossing(now.a.el) && crossing(now.b.el)) p.show *= 1 - 0.85 * Math.sin(Math.PI * now.f);
      return p;
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (!W || !H) return;
      const still = reduce.matches;
      const view = look ? H : window.innerHeight;
      const zones = look ? [{ theme: "night" as const, top: 0, bottom: H }] : zonesOf(days, H);
      if (!look) {
        const over = zones.find((z) => z.top <= 44 && z.bottom > 44)?.theme ?? "night";
        if (root.dataset.over !== over) root.dataset.over = over;
      }
      const goalPose = target(W, view);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016;
      last = now;
      if (still) {
        const key = `${Object.values(goalPose).map((v) => v.toFixed(2)).join()}|${W}x${H}|${[...pins].join()}|${zones.map((z) => Math.round(z.top)).join()}`;
        if (key === stillKey) return;
        stillKey = key;
      }
      if (!cur || still) cur = goalPose;
      else {
        const shape = 1 - Math.exp(-dt * 5);
        const place = 1 - Math.exp(-dt * 16);
        const next = mixPose(cur, goalPose, shape);
        next.x = cur.x + (goalPose.x - cur.x) * place;
        next.y = cur.y + (goalPose.y - cur.y) * place;
        next.handAt = goalPose.handAt;
        cur = next;
      }
      const k = 1 - Math.exp(-dt * 4);
      pointer.on += ((still ? 0 : goal.on) - pointer.on) * k;
      pointer.mx += ((still ? 0 : goal.mx) - pointer.mx) * k;
      pointer.my += ((still ? 0 : goal.my) - pointer.my) * k;
      const since = (now - coil.pulsedAt) / 1000;
      const above = making ? coil.under?.getBoundingClientRect() : undefined;
      const horizon = zones.find((z, i) => z.theme === "day" && zones[i - 1]?.theme === "night")?.top;
      try {
        painter.paint({
          pose: cur,
          zones,
          t: still ? 2 : (now - t0) / 1000,
          dt,
          dpr: Math.min(sharp, window.devicePixelRatio || 1),
          pointer,
          pins,
          under: above ? { x: above.left + above.width / 2, half: above.width / 2 } : null,
          pulse: !still && since < 1.4 ? since : null,
          sun: horizon === undefined ? null : sunOn(horizon, W, view),
          still,
        });
      } catch {
        // A bad frame never stops the page.
      }
      // Under about 45 frames a second, draw with fewer pixels until it keeps up.
      if (now - t0 > 1500 && dt < 0.09) {
        pace += (dt - pace) * 0.06;
        paced++;
        if (paced > 30 && pace > 0.022 && sharp > 1) {
          sharp = Math.max(1, sharp - 0.5);
          paced = 0;
        }
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onLeave);
      document.removeEventListener("pointerover", onOver);
      root.removeEventListener("pointerleave", onLeave);
      delete root.dataset.over;
    };
  }, [look, loops]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className={look ? "pointer-events-none absolute inset-0 size-full" : "pointer-events-none fixed inset-x-0 top-0 h-[min(100lvh,1600px)] w-full"}
    />
  );
}

/** Where a placeholder is, or null when this screen size leaves it out. An edge has no size and still counts. */
function boxOf(el: HTMLElement, inside?: HTMLElement): Box | null {
  const r = el.getBoundingClientRect();
  if (!r.width && el.dataset.coil !== "edge") return null;
  const from = inside?.getBoundingClientRect();
  return { left: r.left - (from?.left ?? 0), top: r.top - (from?.top ?? 0), width: r.width, height: r.height };
}

/** The parts of the window on night and on paper, from top to bottom. */
function zonesOf(days: readonly HTMLElement[], H: number): Zone[] {
  const out: Zone[] = [];
  let y = Number.NEGATIVE_INFINITY;
  for (const el of days) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0) {
      y = r.bottom;
      continue;
    }
    if (r.top >= H) break;
    out.push({ theme: "night", top: y, bottom: r.top }, { theme: "day", top: r.top, bottom: r.bottom });
    y = r.bottom;
  }
  if (y < H) out.push({ theme: "night", top: y, bottom: H + 1e4 });
  return out.filter((z) => z.bottom > 0 && z.top < H);
}
