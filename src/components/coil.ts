/** What the page asks of the coil behind it. The coil reads this on every frame. */
export const coil = {
  /** Loops held hot, by number. */
  pins: new Set<number>(),
  pulsedAt: Number.NEGATIVE_INFINITY,
  /** What the coil lies under. The part below it is held hot. */
  under: null as Element | null,
};

/** Sends one pulse of heat along the wire, from end to end. */
export function pulse() {
  coil.pulsedAt = performance.now();
}

/** Holds one loop hot, or lets go of the last one. */
export function pin(loop: number | null) {
  coil.pins.clear();
  if (loop !== null) coil.pins.add(loop);
}

/** How far the night has gone, 0 at 10 PM and 1 at 10 AM, from where its section is on screen. */
export function nightGone(top: number, height: number, viewportHeight: number): number {
  return Math.max(0, Math.min(1, -top / Math.max(1, (height - viewportHeight) * 0.92)));
}
