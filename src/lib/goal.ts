/**
 * The number in a goal, for the goal tracker: "300 signups" is 300, "1,000 downloads" is 1000
 * and "5k visitors" is 5000. Null when the goal has no number.
 */
export function goalNumber(goal: string): number | null {
  const match = goal.match(/(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/i);
  if (!match) return null;
  const value = Number(match[1]!.replace(/,/g, "")) * (match[2] ? 1000 : 1);
  return Number.isFinite(value) ? Math.round(value) : null;
}
