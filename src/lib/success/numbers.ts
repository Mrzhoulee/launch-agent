import type { IntegrationId, ProspectKind, ProspectResearch, SalesChannel } from "../types";
import { rate, type Count } from "./compare";

/**
 * The success rate page's numbers, counted from what Ignita has saved: who was
 * written to in Sales and who answered, and which posts brought clicks. Nothing
 * here is estimated.
 */

/** A reply often takes a few days. People written to more recently than this may still answer. */
export const SETTLE_DAYS = 3;
const DAY = 86_400_000;

/** One person in Sales who was written to. */
export type Contacted = {
  channel: SalesChannel;
  kind: ProspectKind;
  fit: ProspectResearch["fit"];
  /** How the message scored on Ignita's reply chance checks. */
  chance: "high" | "medium" | "low";
  product: string;
  sentAt: Date;
  replied: boolean;
  /** Follow ups that had gone out when they answered, or so far. */
  followUpsSent: number;
  customer: boolean;
};

/** One post or email that went out. clicks is null when it had no tracked link, so nothing could be counted. */
export type SentPost = { tool: IntegrationId; title: string; url: string | null; sentAt: Date; clicks: number | null };

export type Group = {
  id: string;
  label: string;
  written: number;
  replied: number;
  /** Out of 100. Null until enough people were written to. */
  rate: number | null;
  /** The same count without the people who may still answer, so groups are compared fairly. */
  settled: Count;
};

export type ToolRow = {
  tool: IntegrationId;
  sent: number;
  /** Posts with a link that could be counted. */
  tracked: number;
  clicks: number;
  perPost: number | null;
};

export type Outreach = {
  all: Group;
  /** Written to in the last few days with no answer yet. */
  mayStillAnswer: number;
  customers: number;
  channels: Group[];
  fits: Group[];
  chances: Group[];
  kinds: Group[];
  products: Group[];
  /** Which message got the answer. Only counts people who replied. */
  repliedAfter: { first: number; followUp: number };
};

export type Posts = { sent: number; tracked: number; clicks: number; tools: ToolRow[]; best: SentPost[] };

export type SuccessNumbers = { outreach: Outreach; posts: Posts };

const CHANNEL_LABEL: Record<SalesChannel, string> = { email: "Email", x: "X DM", linkedin: "LinkedIn", other: "Other DM" };
const FIT_LABEL: Record<ProspectResearch["fit"], string> = { strong: "Strong fit", some: "Some fit", weak: "Weak fit" };
const CHANCE_LABEL: Record<Contacted["chance"], string> = { high: "High reply chance", medium: "Medium reply chance", low: "Low reply chance" };
const KIND_LABEL: Record<ProspectKind, string> = { buyer: "Possible customers", creator: "Creators" };

function settled(p: Contacted, now: Date): boolean {
  return now.getTime() - p.sentAt.getTime() >= SETTLE_DAYS * DAY;
}

function group(id: string, label: string, people: Contacted[], now: Date): Group {
  const done = people.filter((p) => settled(p, now));
  const replied = people.filter((p) => p.replied).length;
  return {
    id,
    label,
    written: people.length,
    replied,
    rate: rate({ hits: replied, of: people.length }),
    settled: { hits: done.filter((p) => p.replied).length, of: done.length },
  };
}

/** Splits people by one thing about them, in the order given, leaving out groups with nobody in them. */
function split<K extends string>(people: Contacted[], labels: Record<K, string>, of: (p: Contacted) => K, now: Date): Group[] {
  return (Object.keys(labels) as K[])
    .map((id) => group(id, labels[id], people.filter((p) => of(p) === id), now))
    .filter((g) => g.written > 0);
}

export function outreachNumbers(people: Contacted[], now: Date): Outreach {
  const products = Object.fromEntries([...new Set(people.map((p) => p.product))].map((name) => [name, name]));
  const answered = people.filter((p) => p.replied);
  return {
    all: group("all", "Everyone", people, now),
    mayStillAnswer: people.filter((p) => !p.replied && !settled(p, now)).length,
    customers: people.filter((p) => p.customer && p.kind === "buyer").length,
    channels: split(people, CHANNEL_LABEL, (p) => p.channel, now).sort((a, b) => b.written - a.written),
    fits: split(people, FIT_LABEL, (p) => p.fit, now),
    chances: split(people, CHANCE_LABEL, (p) => p.chance, now),
    kinds: split(people, KIND_LABEL, (p) => p.kind, now),
    products: split(people, products, (p) => p.product, now).sort((a, b) => b.written - a.written),
    repliedAfter: { first: answered.filter((p) => p.followUpsSent === 0).length, followUp: answered.filter((p) => p.followUpsSent > 0).length },
  };
}

export function postNumbers(posts: SentPost[]): Posts {
  const tracked = posts.filter((p) => p.clicks !== null);
  const clicks = (rows: SentPost[]) => rows.reduce((n, p) => n + (p.clicks ?? 0), 0);
  const tools = [...new Set(posts.map((p) => p.tool))].map((tool): ToolRow => {
    const mine = tracked.filter((p) => p.tool === tool);
    return {
      tool,
      sent: posts.filter((p) => p.tool === tool).length,
      tracked: mine.length,
      clicks: clicks(mine),
      perPost: mine.length ? Math.round((clicks(mine) / mine.length) * 10) / 10 : null,
    };
  });
  return {
    sent: posts.length,
    tracked: tracked.length,
    clicks: clicks(tracked),
    tools: tools.sort((a, b) => (b.perPost ?? -1) - (a.perPost ?? -1) || b.sent - a.sent),
    best: tracked
      .filter((p) => p.clicks! > 0)
      .sort((a, b) => b.clicks! - a.clicks!)
      .slice(0, 3),
  };
}
