import type { IntegrationId } from "../types";
import { isChannel } from "./catalog";

/** This file has no server code so the setup screens can use it. */

/**
 * The tools Ignita leans on by default, because they are where a founder finds
 * the next hundred users. Plans go to the ones that are connected, and Claude can
 * leave one out when it does not fit. Other tools still work when a person picks them.
 */
export const FOCUS_TOOLS: readonly IntegrationId[] = [
  "facebook",
  "instagram",
  "tiktok",
  "reddit",
  "gmail",
  "x",
  "linkedin",
  "buffer",
  "postiz",
  "canva",
  "mailchimp",
  "product_hunt",
];

/** What connecting a focus tool changes, in a few words. The ones left out have nothing to connect. */
export const FOCUS_GAIN: Partial<Record<IntegrationId, string>> = {
  facebook: "your Page posts go out by themselves",
  instagram: "your posts go out by themselves",
  tiktok: "your finished clips go out by themselves",
  x: "your posts go out by themselves",
  linkedin: "your posts go out by themselves",
  gmail: "Claude writes to your contacts from your own address",
  buffer: "one connection posts to Facebook, Instagram, TikTok, LinkedIn and X",
  postiz: "one connection posts to Facebook, Instagram, TikTok, LinkedIn and X",
  canva: "every post that needs one gets a finished design",
  mailchimp: "campaigns for your list are written and ready to send",
};

export function isFocus(id: IntegrationId): boolean {
  return FOCUS_TOOLS.includes(id);
}

/**
 * connected: Ignita posts or sends there, on its own connection or through Buffer or Postiz.
 * by_hand: has no connection to make, so it is always ready. Reddit and Product Hunt work this way.
 * one_tap: could be connected and is not. A person posts what Claude fills in.
 * off: does nothing until it is connected.
 */
export type Readiness = "connected" | "by_hand" | "one_tap" | "off";

/** Where people see posts in a feed. One of these connected means one tap posting is not needed. */
export const FEEDS: readonly IntegrationId[] = ["x", "linkedin", "facebook", "instagram", "tiktok", "threads", "bluesky", "mastodon", "pinterest", "youtube"];

/** How many one tap feeds a workspace with no connected feed gets, so its plan stays something a person can keep up with. */
const ONE_TAP_FEEDS = 2;

export type PlanTools = {
  /** Focus tools that get most of the plan. */
  focus: IntegrationId[];
  /** Other ready tools the person picked. They get a small share. */
  extra: IntegrationId[];
  /** Picked, but left out of the plan because they are not connected. */
  left: IntegrationId[];
  /** Whether Claude makes a Canva design for each visual post. */
  canva: boolean;
};

/**
 * Splits the tools picked for a launch into what the plan uses and what waits for a connection.
 * Only connected tools and the ones with nothing to connect are planned. With no connected feed,
 * the first one tap feeds stay in, so a new workspace still gets posts it can publish itself.
 */
export function planTools(picked: IntegrationId[], ready: (id: IntegrationId) => Readiness, opts: { canva?: boolean; simulate?: boolean } = {}): PlanTools {
  const channels = [...new Set(picked.filter(isChannel))];
  const state = new Map(channels.map((id) => [id, opts.simulate ? ("connected" as const) : ready(id)]));
  const hasFeed = channels.some((id) => FEEDS.includes(id) && state.get(id) === "connected");
  const oneTap = hasFeed ? [] : byFocus(channels.filter((id) => state.get(id) === "one_tap")).slice(0, ONE_TAP_FEEDS);
  let use = channels.filter((id) => state.get(id) === "connected" || state.get(id) === "by_hand" || oneTap.includes(id));
  // Nothing picked is ready yet. A plan for the picked tools is still better than an empty one.
  if (use.length === 0) use = channels;
  return {
    focus: use.filter(isFocus),
    extra: use.filter((id) => !isFocus(id)),
    left: channels.filter((id) => !use.includes(id)),
    canva: opts.canva ?? false,
  };
}

/** X and LinkedIn first, because they open with the post filled in. Then the other focus tools, then the rest. */
function byFocus(ids: IntegrationId[]): IntegrationId[] {
  const rank = (id: IntegrationId) => (id === "x" ? 0 : id === "linkedin" ? 1 : isFocus(id) ? 2 : 3);
  return [...ids].sort((a, b) => rank(a) - rank(b));
}
