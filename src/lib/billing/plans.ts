/**
 * Launch Agent plans. Prices are in US dollars. Yearly is two months free.
 * This file has no server code so pages can import it.
 */

export const PLAN_IDS = ["free", "starter", "pro", "team"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export type Plan = {
  id: PlanId;
  name: string;
  monthly: number;
  yearly: number;
  /** Launches running at the same time. Null is unlimited. */
  launches: number | null;
  /** Times Claude writes, plans, rewrites or reads something, per calendar month. */
  claudeActions: number;
  /** People in the workspace, counting open invites. Null is unlimited. */
  seats: number | null;
  blurb: string;
};

export const PLANS: Record<PlanId, Plan> = {
  free: { id: "free", name: "Free", monthly: 0, yearly: 0, launches: 1, claudeActions: 100, seats: 2, blurb: "Run a full launch with Claude. No card needed." },
  starter: { id: "starter", name: "Starter", monthly: 9, yearly: 90, launches: 3, claudeActions: 600, seats: 3, blurb: "For founders who launch often." },
  pro: { id: "pro", name: "Pro", monthly: 19, yearly: 190, launches: 10, claudeActions: 2000, seats: 10, blurb: "For small teams running several launches." },
  team: { id: "team", name: "Team", monthly: 49, yearly: 490, launches: null, claudeActions: 6000, seats: null, blurb: "For agencies and bigger teams." },
};

/** What every plan gets, so nobody is locked out of a feature. */
export const EVERY_PLAN = [
  "Every tool and connection",
  "Prep kit, product page reading and launch plans",
  "Unlimited contacts and outreach emails",
  "Approval queue and automatic posting",
];

export function isPlanId(value: string): value is PlanId {
  return (PLAN_IDS as readonly string[]).includes(value);
}

export function limitText(n: number | null): string {
  return n === null ? "Unlimited" : n.toLocaleString("en-US");
}
