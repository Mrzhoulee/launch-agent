import type { ClipPayload } from "./types";

/**
 * Builds an SRT caption file from a clip plan: the hook first, then one caption per shot,
 * spread across the clip's length. CapCut and most editors import SRT directly.
 */
export function clipToSrt(clip: ClipPayload): string {
  const lines = [clip.hook, ...clip.shots].map((l) => l.trim()).filter(Boolean);
  const total = Math.max(5, clip.lengthSeconds) * 1000;
  const slot = Math.floor(total / Math.max(1, lines.length));
  return lines
    .map((text, i) => {
      const start = i * slot;
      const end = i === lines.length - 1 ? total : (i + 1) * slot - 100;
      return `${i + 1}\n${stamp(start)} --> ${stamp(end)}\n${text}\n`;
    })
    .join("\n");
}

function stamp(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(r, 3)}`;
}

/** The full script as plain text, for pasting into an editor. */
export function clipScript(clip: ClipPayload): string {
  return [`Hook: ${clip.hook}`, "", ...clip.shots.map((s, i) => `${i + 1}. ${s}`), "", `Caption: ${clip.caption}`].join("\n");
}
