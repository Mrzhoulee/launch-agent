"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The top bar's glass. In Chrome and Edge what passes behind it bends at the edge, the way it does through a real
 * tube of glass. The bend is a layer of its own behind the blurred pane, because some browsers accept the filter and
 * then draw nothing: the bar stays readable without it.
 */
export function GlassBar({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [lens, setLens] = useState<{ w: number; h: number; map: string } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !bendsBackdrops()) return;
    const size = new ResizeObserver(() => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const map = lensMap(w, h);
      if (map) setLens({ w, h, map });
    });
    size.observe(el);
    return () => size.disconnect();
  }, []);

  return (
    <div ref={ref} className={`glass-bar ${className}`}>
      {lens ? (
        <span aria-hidden="true" className="glass-lens" style={{ backdropFilter: "url(#glass-bar)" }}>
          <svg width="0" height="0" className="absolute">
            <filter id="glass-bar" x="0" y="0" width={lens.w} height={lens.h} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
              <feImage href={lens.map} x="0" y="0" width={lens.w} height={lens.h} preserveAspectRatio="none" result="map" />
              <feDisplacementMap in="SourceGraphic" in2="map" scale={BEND} xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </svg>
        </span>
      ) : null}
      <span aria-hidden="true" className="glass-pane" />
      {children}
    </div>
  );
}

/** How far the edge bends what is behind it, in pixels, and how wide that edge is. */
const BEND = 72;
const EDGE = 20;

/** Only Chromium draws an SVG filter on what is behind an element. Others say they do, then show nothing. */
function bendsBackdrops(): boolean {
  const ua = (navigator as Navigator & { userAgentData?: { brands?: Array<{ brand: string }> } }).userAgentData;
  return Boolean(ua?.brands?.some((b) => b.brand === "Chromium"));
}

/** A picture whose red and green say how far to shift each pixel: none in the middle, toward the middle at the edge. */
function lensMap(w: number, h: number): string | null {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const g = cv.getContext("2d");
  if (!g || !w || !h) return null;
  const img = g.createImageData(w, h);
  const r = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = Math.max(0, Math.abs(x + 0.5 - w / 2) - (w / 2 - r)) * Math.sign(x + 0.5 - w / 2);
      const py = y + 0.5 - r;
      const d = Math.hypot(px, py) || 1;
      const k = Math.max(0, 1 - (r - d) / EDGE) ** 2;
      const at = (y * w + x) * 4;
      img.data[at] = 128 - (px / d) * k * 127;
      img.data[at + 1] = 128 - (py / d) * k * 127;
      img.data[at + 2] = 128;
      img.data[at + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return cv.toDataURL();
}
