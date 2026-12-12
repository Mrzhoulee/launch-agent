/**
 * Ignita plans. Prices are in US dollars. Yearly is two months free.
 * This file has no server code so pages can import it.
 */

import type { IntegrationId } from "../types";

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
  /** Tools the plan can connect and use. Null is every tool. */
  tools: readonly IntegrationId[] | null;
  blurb: string;
};

/** The 8 tools on the Free plan: email, calendar and the main places a launch goes. Everything else is Starter and up. */
export const FREE_TOOLS: readonly IntegrationId[] = ["gmail", "google_calendar", "x", "linkedin", "reddit", "product_hunt", "hacker_news", "discord"];

export const PLANS: Record<PlanId, Plan> = {
  free: { id: "free", name: "Free", monthly: 0, yearly: 0, launches: 1, claudeActions: 10, seats: 1, tools: FREE_TOOLS, blurb: "Try Claude on one launch. No card needed." },
  starter: { id: "starter", name: "Starter", monthly: 9, yearly: 90, launches: 3, claudeActions: 600, seats: 3, tools: null, blurb: "For founders who launch often." },
  pro: { id: "pro", name: "Pro", monthly: 19, yearly: 190, launches: 10, claudeActions: 2000, seats: 10, tools: null, blurb: "For small teams running several launches." },
  team: { id: "team", name: "Team", monthly: 49, yearly: 490, launches: null, claudeActions: 6000, seats: null, tools: null, blurb: "For agencies and bigger teams." },
};

/** What every plan gets. */
export const EVERY_PLAN = [
  "Prep kit, product page reading and launch plans",
  "Unlimited contacts and outreach emails",
  "Approval queue and automatic posting",
];

export function isPlanId(value: string): value is PlanId {
  return (PLAN_IDS as readonly string[]).includes(value);
}

export function canUseTool(plan: Plan, id: IntegrationId): boolean {
  return plan.tools === null || plan.tools.includes(id);
}

export function toolsText(plan: Plan): string {
  return plan.tools === null ? "Every tool" : `${plan.tools.length} tools`;
}

export function limitText(n: number | null): string {
  return n === null ? "Unlimited" : n.toLocaleString("en-US");
}
