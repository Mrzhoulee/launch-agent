import type { ScanCheck, ScanCheckId } from "../types";

/** Plain facts about product scans, safe to use in the browser. */

/** What each check asks. The order here is the order on the report. */
export const SCAN_CHECK_INFO: Record<ScanCheckId, { label: string; question: string }> = {
  pitch: { label: "Clear pitch", question: "Can a stranger tell what it does in five seconds?" },
  audience: { label: "Clear buyer", question: "Does it name who it is for and their problem?" },
  proof: { label: "Proof", question: "Does anything show it works, like users, numbers, reviews or a demo?" },
  pricing: { label: "Pricing", question: "Can a visitor see what it costs?" },
  action: { label: "Next step", question: "Is there one clear thing to do next?" },
  reach: { label: "Where buyers are", question: "Are its buyers easy to find and reach?" },
};

/** The overall score: the average of the checks, out of 100. */
export function overallScore(checks: Pick<ScanCheck, "score">[]): number {
  if (!checks.length) return 0;
  const total = checks.reduce((n, c) => n + c.score, 0);
  return Math.round((total / checks.length) * 10);
}

export function scoreTone(score: number, outOf = 100): "good" | "fair" | "poor" {
  const p = score / outOf;
  return p >= 0.7 ? "good" : p >= 0.4 ? "fair" : "poor";
}

