/**
 * Telling a real difference from luck. Founders send tens of messages, not
 * thousands, so one extra reply moves a percentage a lot. Ignita only says one
 * group does better than another when a gap that size would rarely be chance.
 */

export type Count = { hits: number; of: number };

/** Below this many people a percentage says more about luck than about the messages, so none is shown. */
export const ENOUGH = 10;
/** How often a gap this big may be plain luck before Ignita stays quiet about it. */
const LUCK = 0.05;

export function rate(c: Count): number | null {
  return c.of >= ENOUGH ? Math.round((c.hits / c.of) * 100) : null;
}

function logChoose(n: number, k: number): number {
  let sum = 0;
  for (let i = 1; i <= k; i++) sum += Math.log(n - k + i) - Math.log(i);
  return sum;
}

/** The chance of a gap at least this big when both groups are really the same (Fisher's exact test, one sided). */
export function chanceOfGap(a: Count, b: Count): number {
  const hits = a.hits + b.hits;
  const total = a.of + b.of;
  const all = logChoose(total, hits);
  let p = 0;
  for (let k = a.hits; k <= Math.min(a.of, hits); k++) {
    if (hits - k > b.of) continue;
    p += Math.exp(logChoose(a.of, k) + logChoose(b.of, hits - k) - all);
  }
  return Math.min(1, p);
}

/** True when a does better than b, both have enough people, and it is unlikely to be luck. */
export function clearlyBetter(a: Count, b: Count): boolean {
  if (a.of < ENOUGH || b.of < ENOUGH) return false;
  return a.hits / a.of > b.hits / b.of && chanceOfGap(a, b) <= LUCK;
}
