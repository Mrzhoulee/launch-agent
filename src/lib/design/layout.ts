import { createHash } from "node:crypto";
import type { ActionKind, DesignCopy } from "../types";

/**
 * Turns the words of a design into pages of simple shapes and text, in pixels.
 * The colors stay the same for a whole launch, so its posts look like one brand,
 * and the layout changes from post to post so the feed does not repeat itself.
 */

export type Box = { x: number; y: number; w: number; h: number };
export type Shape = { type: "rect"; box: Box; fill: string; round?: number };
export type Words = {
  type: "text";
  box: Box;
  text: string;
  /** Letter height in pixels. */
  size: number;
  color: string;
  bold?: boolean;
  align?: "left" | "center";
  valign?: "top" | "middle" | "bottom";
};
export type Page = { background: string; items: (Shape | Words)[] };
export type Design = { width: number; height: number; pages: Page[] };

type Palette = { bg: string; ink: string; soft: string; accent: string; onAccent: string };

const PALETTES: Palette[] = [
  { bg: "#0B2545", ink: "#FFFFFF", soft: "#B7C9E2", accent: "#FFB703", onAccent: "#0B2545" },
  { bg: "#0F5132", ink: "#FFFFFF", soft: "#BFE0CD", accent: "#C7F464", onAccent: "#0F3D27" },
  { bg: "#FFD23F", ink: "#1B1B1E", soft: "#4F4200", accent: "#D7263D", onAccent: "#FFFFFF" },
  { bg: "#DCEBFF", ink: "#0A2540", soft: "#3E5672", accent: "#1D4ED8", onAccent: "#FFFFFF" },
  { bg: "#5F0F40", ink: "#FFFFFF", soft: "#EBC7DA", accent: "#FB8B24", onAccent: "#3A0826" },
  { bg: "#FFFFFF", ink: "#111111", soft: "#4B4B4B", accent: "#0E7A3B", onAccent: "#FFFFFF" },
];

function pick(seed: string, n: number): number {
  return createHash("sha256").update(seed).digest().readUInt32BE(0) % n;
}

// Text fitting. The server has no browser to measure text with, so it uses the letter widths of the font the designs are set in.

/** Montserrat Bold, in hundredths of the letter height, for the characters from space to ~. */
const WIDTHS = [
  28, 29, 44, 72, 64, 88, 73, 23, 36, 36, 43, 60, 26, 39, 26, 39, 68, 39, 59, 59, 69, 60, 64, 62, 66, 64, 26, 26, 60, 60, 60, 59, 104, 77, 76, 72, 83, 67, 64, 77, 81, 33, 54, 74, 60, 96,
  81, 84, 73, 84, 74, 64, 62, 79, 75, 116, 71, 68, 67, 37, 39, 37, 60, 50, 60, 62, 69, 59, 69, 63, 39, 70, 69, 30, 31, 66, 30, 105, 69, 66, 69, 69, 43, 53, 44, 69, 60, 94, 60, 60, 54, 39, 31, 39, 60,
];
/** Room for a different font standing in, and for rounding. */
const SPARE = 1.04;

const THAI = /[\u0E00-\u0E7F]/;

function charWidth(c: string): number {
  // Accents and Thai vowels above or below a letter take no width of their own.
  if (/\p{M}/u.test(c)) return 0;
  const known = WIDTHS[c.charCodeAt(0) - 32];
  if (known) return known / 100;
  const base = WIDTHS[c.normalize("NFD").charCodeAt(0) - 32];
  if (base) return base / 100;
  if (/[\u2E80-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/.test(c)) return 1.02;
  if (THAI.test(c)) return 0.66;
  return 0.8;
}

export function textWidth(text: string, size: number): number {
  let w = 0;
  for (const c of text) w += charWidth(c);
  return w * size * SPARE;
}

/** Height of one line. Thai needs more, for the marks above and below. */
export function lineHeight(text: string): number {
  return THAI.test(text) ? 1.5 : 1.2;
}

/** How many lines the text takes at this size. A word longer than the line is broken, as in Thai or Japanese. */
export function lineCount(text: string, size: number, width: number): number {
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    let used = 0;
    lines++;
    for (const word of paragraph.split(" ")) {
      const w = textWidth(word, size);
      const gap = used ? textWidth(" ", size) : 0;
      if (used + gap + w <= width) {
        used += gap + w;
        continue;
      }
      if (used) lines++;
      const rows = Math.ceil(w / width) || 1;
      lines += rows - 1;
      used = w - (rows - 1) * width;
    }
  }
  return lines;
}

/** The largest size, up to max, at which the text fits the box. */
export function fit(text: string, box: { w: number; h: number }, max: number, min = 20): number {
  for (let size = Math.round(max); size > min; size -= 2) {
    // A long word must not be split across lines when a smaller size would hold it.
    const longest = Math.max(...text.split(/\s+/).map((w) => textWidth(w, size)));
    const splits = longest > box.w && /\s/.test(text.trim());
    if (!splits && lineCount(text, size, box.w) * size * lineHeight(text) <= box.h) return size;
  }
  return min;
}

function words(text: string, box: Box, max: number, color: string, more: Partial<Words> = {}): Words {
  const size = fit(text, box, max);
  return { type: "text", text, box: { ...box, w: even(text, size, box.w) }, size, color, ...more };
}

/** The narrowest width that keeps the same number of lines, so no line is left with a single word. */
function even(text: string, size: number, width: number): number {
  const lines = lineCount(text, size, width);
  if (lines < 2) return width;
  let low = width * 0.5;
  let high = width;
  while (high - low > 4) {
    const mid = (low + high) / 2;
    if (lineCount(text, size, mid) === lines) high = mid;
    else low = mid;
  }
  return Math.min(width, Math.round(high * 1.02));
}

const rect = (x: number, y: number, w: number, h: number, fill: string, round?: number): Shape => ({ type: "rect", box: { x, y, w, h }, fill, ...(round ? { round } : {}) });

export type LayoutInput = {
  copy: DesignCopy;
  /** The product or launch name, printed small. */
  brand: string;
  /** The site people should go to, like acme.com. Empty when there is none. */
  site: string;
  size: { width: number; height: number };
  kind: ActionKind;
  /** Product Hunt gets one gallery image per point. */
  gallery?: boolean;
  /** Same launch, same colors. */
  colorSeed: string;
  /** Another post, another layout. */
  layoutSeed: string;
};

export function layoutDesign(input: LayoutInput): Design {
  const { width, height } = input.size;
  const palette = PALETTES[pick(input.colorSeed, PALETTES.length)]!;
  const frame = { ...input, w: width, h: height, p: palette };
  if (input.kind === "clip") return { width, height, pages: clipPages(frame) };
  const first = !input.gallery && input.copy.points.length >= 2 ? listPage(frame) : pick(input.layoutSeed, 2) ? blockPage(frame) : boldPage(frame);
  const rest = input.gallery ? input.copy.points.map((point, i) => pointPage(frame, point, i)) : [];
  return { width, height, pages: [first, ...rest] };
}

type Frame = LayoutInput & { w: number; h: number; p: Palette };

/** Name at the top left with a small mark, site at the bottom left. */
function signature(f: Frame, ink: string, mark: string, area: Box): (Shape | Words)[] {
  const s = Math.max(24, Math.round(Math.min(f.w, f.h) * 0.034));
  return [
    rect(area.x, area.y + s * 0.18, s * 0.8, s * 0.8, mark, s * 0.2),
    { type: "text", text: f.brand, box: { x: area.x + s * 1.25, y: area.y, w: area.w - s * 1.25, h: s * 1.4 }, size: fit(f.brand, { w: area.w - s * 1.25, h: s * 1.4 }, s), color: ink, bold: true, valign: "top" },
    ...(f.site ? [{ type: "text", text: f.site, box: { x: area.x, y: area.y + area.h - s * 1.3, w: area.w, h: s * 1.4 }, size: s, color: ink, bold: true, valign: "bottom" } satisfies Words] : []),
  ];
}

/** One big line on a full color page. */
function boldPage(f: Frame): Page {
  const { w, h, p } = f;
  const m = Math.round(Math.min(w, h) * 0.085);
  const head = Math.round(h * (f.copy.sub ? 0.46 : 0.6));
  const top = Math.round(h * 0.2);
  const s = Math.max(24, Math.round(Math.min(w, h) * 0.034));
  const subTop = top + head + h * 0.055;
  // The line under the headline ends above the site, also on a low cover.
  const subRoom = Math.min(h * 0.14, h - m - s * 1.5 - subTop);
  return {
    background: p.bg,
    items: [
      ...signature(f, p.ink, p.accent, { x: m, y: m, w: w - 2 * m, h: h - 2 * m }),
      words(f.copy.headline, { x: m, y: top, w: w - 2 * m, h: head }, Math.min(w, h) * 0.15, p.ink, { bold: true, valign: "middle" }),
      ...(f.copy.sub
        ? [
            rect(m, top + head + h * 0.025, w * 0.09, Math.max(6, h * 0.009), p.accent),
            words(f.copy.sub, { x: m, y: subTop, w: w - 2 * m, h: subRoom }, Math.min(w, h) * 0.052, p.soft, { valign: "top" }),
          ]
        : []),
    ],
  };
}

/** A color block with the point, and the rest beside or under it. */
function blockPage(f: Frame): Page {
  const { w, h, p } = f;
  const wide = w > h * 1.15;
  const m = Math.round(Math.min(w, h) * 0.08);
  const block: Box = wide ? { x: 0, y: 0, w: Math.round(w * 0.64), h } : { x: 0, y: 0, w, h: Math.round(h * 0.64) };
  const side: Box = wide ? { x: block.w, y: 0, w: w - block.w, h } : { x: 0, y: block.h, w, h: h - block.h };
  const s = Math.max(24, Math.round(Math.min(w, h) * 0.034));
  const pad = wide ? m * 0.8 : m;
  const inner: Box = { x: side.x + pad, y: side.y + m * (wide ? 1 : 0.7), w: side.w - pad * 2, h: side.h - m * (wide ? 2 : 1.4) };
  return {
    background: p.bg,
    items: [
      { type: "rect", box: block, fill: p.accent },
      words(f.copy.headline, { x: m, y: m, w: block.w - 2 * m, h: block.h - 2 * m }, Math.min(w, h) * 0.17, p.onAccent, { bold: true, valign: "bottom" }),
      words(f.brand, { x: inner.x, y: inner.y, w: inner.w, h: s * 1.4 }, s, p.ink, { bold: true, valign: "top" }),
      ...(f.copy.sub
        ? [words(f.copy.sub, { x: inner.x, y: inner.y + s * 2.1, w: inner.w, h: inner.h - s * 4 }, Math.min(w, h) * 0.055, p.ink, { valign: wide ? "middle" : "top" })]
        : []),
      ...(f.site ? [words(f.site, { x: inner.x, y: inner.y + inner.h - s * 1.4, w: inner.w, h: s * 1.4 }, s, p.soft, { bold: true, valign: "bottom" })] : []),
    ],
  };
}

/** A headline with two or three points under it. */
function listPage(f: Frame): Page {
  const { w, h, p } = f;
  const m = Math.round(Math.min(w, h) * 0.085);
  const top = Math.round(h * 0.17);
  const head = Math.round(h * 0.25);
  const rows = f.copy.points.slice(0, 3);
  const start = top + head + Math.round(h * 0.04);
  const room = h - m * 1.9 - start;
  const row = room / rows.length;
  const dot = Math.min(row * 0.62, Math.min(w, h) * 0.085);
  const size = Math.min(...rows.map((r) => fit(r, { w: w - 2 * m - dot * 1.5, h: row * 0.86 }, Math.min(w, h) * 0.06)));
  return {
    background: p.bg,
    items: [
      ...signature(f, p.ink, p.accent, { x: m, y: m, w: w - 2 * m, h: h - 2 * m }),
      words(f.copy.headline, { x: m, y: top, w: w - 2 * m, h: head }, Math.min(w, h) * 0.115, p.ink, { bold: true, valign: "middle" }),
      ...rows.flatMap((text, i): (Shape | Words)[] => {
        const y = start + i * row + (row - dot) / 2;
        return [
          rect(m, y, dot, dot, p.accent, dot / 2),
          { type: "text", text: String(i + 1), box: { x: m, y, w: dot, h: dot }, size: Math.round(dot * 0.5), color: p.onAccent, bold: true, align: "center", valign: "middle" },
          { type: "text", text, box: { x: m + dot * 1.5, y: start + i * row, w: w - 2 * m - dot * 1.5, h: row }, size, color: p.ink, valign: "middle" },
        ];
      }),
    ],
  };
}

/** One gallery image for one point. */
function pointPage(f: Frame, text: string, i: number): Page {
  const { w, h, p } = f;
  const m = Math.round(Math.min(w, h) * 0.085);
  const flip = i % 2 === 0;
  const bg = flip ? p.accent : p.bg;
  const ink = flip ? p.onAccent : p.ink;
  return {
    background: bg,
    items: [
      ...signature(f, ink, flip ? p.bg : p.accent, { x: m, y: m, w: w - 2 * m, h: h - 2 * m }),
      words(text, { x: m, y: h * 0.22, w: w - 2 * m, h: h * 0.56 }, Math.min(w, h) * 0.15, ink, { bold: true, valign: "middle" }),
    ],
  };
}

/**
 * A cover, one page per shot and a last page with the site. Apps cover the top, the bottom
 * and the right edge of a vertical video with their own buttons, so words stay clear of those.
 */
function clipPages(f: Frame): Page[] {
  const { w, h, p } = f;
  const x = Math.round(w * 0.08);
  const safe: Box = { x, y: Math.round(h * 0.18), w: Math.round(w * 0.8), h: Math.round(h * 0.5) };
  const name = (ink: string): Words => ({ type: "text", text: f.brand, box: { x, y: h * 0.12, w: w * 0.8, h: 60 }, size: fit(f.brand, { w: w * 0.8, h: 60 }, 42), color: ink, bold: true });
  const cover: Page = {
    background: p.accent,
    items: [name(p.onAccent), words(f.copy.headline, safe, 150, p.onAccent, { bold: true, valign: "middle" })],
  };
  const dot = 96;
  const shots = f.copy.points.map(
    (text, i): Page => ({
      background: p.bg,
      items: [
        name(p.ink),
        rect(x, safe.y + 90, dot, dot, p.accent, dot / 2),
        { type: "text", text: String(i + 1), box: { x, y: safe.y + 90, w: dot, h: dot }, size: 48, color: p.onAccent, bold: true, align: "center", valign: "middle" },
        words(text, { ...safe, y: safe.y + 90 + dot + 50, h: safe.h - 90 - dot - 50 }, 124, p.ink, { bold: true, valign: "top" }),
      ],
    }),
  );
  const end: Page | null = f.site
    ? { background: p.accent, items: [words(f.brand, { ...safe, h: safe.h * 0.6 }, 130, p.onAccent, { bold: true, valign: "bottom" }), words(f.site, { ...safe, y: safe.y + safe.h * 0.66, h: safe.h * 0.3 }, 64, p.onAccent, { valign: "top" })] }
    : null;
  return [cover, ...shots, ...(end ? [end] : [])];
}
