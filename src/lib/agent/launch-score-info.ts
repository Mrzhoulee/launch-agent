import type { LaunchCheck, LaunchCheckId } from "../types";
import { scoreTone } from "./scan-info";

/** Plain facts about launch scores, safe to use in the browser. */

type Info = {
  label: string;
  question: string;
  /** Where the founder goes to raise it, when there is a place for that. */
  where?: (launchId: string) => { href: string; label: string };
};

const askClaude = () => ({ href: "/app/claude", label: "Change it with Ask Claude" });

/** What each check asks. The order here is the order on the report. */
export const LAUNCH_CHECK_INFO: Record<LaunchCheckId, Info> = {
  need: { label: "Real need", question: "Do these people have this problem now, and would they act on it?" },
  audience: { label: "Clear audience", question: "Is it a group you could name and find?", where: askClaude },
  offer: { label: "Clear offer", question: "Can a stranger tell what it is and why it beats what they use now?", where: askClaude },
  proof: { label: "Proof", question: "Does anything show it works?" },
  reach: { label: "Reach", question: "Can you already get in front of enough people?", where: () => ({ href: "/app/sales", label: "Find people in Sales" }) },
  channels: { label: "Right places", question: "Does the plan go where these people spend time?", where: (id) => ({ href: `/app/launches/${id}`, label: "Open the plan" }) },
  goal: { label: "Goal you can hit", question: "Does the goal fit your reach and the time left?", where: askClaude },
  ready: { label: "Ready in time", question: "Will the link, tools and prep be done?", where: (id) => ({ href: `/app/launches/${id}`, label: "Open the checklist" }) },
};

export const SCORE_WORD = { good: "Good chance", fair: "Could go either way", poor: "Unlikely as it stands" } as const;

export function scoreWord(score: number): string {
  return SCORE_WORD[scoreTone(score)];
}

/** The lowest checks first, each with the most points the whole score could gain from it. A check at 9 or 10 needs nothing. */
export function fixFirst(checks: LaunchCheck[]): Array<LaunchCheck & { upTo: number }> {
  return checks
    .filter((c) => c.score < 9 && c.fix)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((c) => ({ ...c, upTo: Math.round(((10 - c.score) * 10) / checks.length) }));
}
