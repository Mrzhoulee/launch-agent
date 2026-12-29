import { CATALOG } from "../integrations/catalog";
import { clearlyBetter, ENOUGH } from "./compare";
import type { Group, SuccessNumbers, ToolRow } from "./numbers";

/**
 * What to do more or less of. Plain rules on the founder's own numbers, so each
 * line can show the counts it comes from. When the numbers are too small to say
 * anything, it says that instead of guessing.
 */

export type Advice = { id: string; title: string; why: string; link?: { href: string; label: string } };

const SALES = { href: "/app/sales?show=send", label: "Open Sales" };
/** Posts a tool needs before its clicks are compared with another tool's. */
const MIN_POSTS = 3;
/** Clicks needed across the two tools being compared. */
const MIN_CLICKS = 20;

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const of = (g: Group) => `${g.replied} of ${g.written}`;

/** The best and worst groups, when the gap holds both for everyone and for the people who had time to answer. */
function gap(groups: Group[]): { best: Group; worst: Group } | null {
  let found: { best: Group; worst: Group; size: number } | null = null;
  for (const best of groups) {
    for (const worst of groups) {
      const now = clearlyBetter({ hits: best.replied, of: best.written }, { hits: worst.replied, of: worst.written });
      if (!now || !clearlyBetter(best.settled, worst.settled)) continue;
      const size = best.replied / best.written - worst.replied / worst.written;
      if (!found || size > found.size) found = { best, worst, size };
    }
  }
  return found;
}

function toolGap(tools: ToolRow[]): { best: ToolRow; worst: ToolRow } | null {
  const ready = tools.filter((t) => t.tracked >= MIN_POSTS && t.perPost !== null).sort((a, b) => b.perPost! - a.perPost!);
  const best = ready[0];
  const worst = ready.at(-1);
  if (!best || !worst || best === worst) return null;
  return best.clicks + worst.clicks >= MIN_CLICKS && best.perPost! >= 2 * worst.perPost! ? { best, worst } : null;
}

export function adviceFor({ outreach, posts }: SuccessNumbers, followUpsDue: number): Advice[] {
  const out: Advice[] = [];
  const { all } = outreach;

  if (followUpsDue > 0) {
    const late = outreach.repliedAfter.followUp;
    out.push({
      id: "follow_ups",
      title: `Send the ${followUpsDue} ${followUpsDue === 1 ? "follow up" : "follow ups"} that ${followUpsDue === 1 ? "is" : "are"} due`,
      why: late > 0 ? `${late} of your ${all.replied} replies came after a follow up, not the first message.` : "These people have not answered yet, and a follow up is ready for each of them.",
      link: { href: "/app/sales?show=waiting", label: "See who is waiting" },
    });
  }

  if (all.settled.of >= 15 && all.replied === 0) {
    out.push({
      id: "no_replies",
      title: "Change the message or the people before you send more",
      why: `You wrote to ${people(all.written)} and nobody has answered. More of the same will likely go the same way.`,
      link: SALES,
    });
  }

  const channel = gap(outreach.channels);
  if (channel) {
    out.push({
      id: "channel",
      title: `Write more by ${channel.best.label}, less by ${channel.worst.label}`,
      why: `${of(channel.best)} answered by ${channel.best.label}. ${of(channel.worst)} did by ${channel.worst.label}.`,
      link: SALES,
    });
  }

  const fit = gap(outreach.fits);
  if (fit) {
    out.push({
      id: "fit",
      title: fit.best.id === "weak" ? "Look again at who you call a weak fit" : `Write to people marked ${fit.best.label.toLowerCase()} first`,
      why: `${of(fit.best)} marked ${fit.best.label.toLowerCase()} answered. ${of(fit.worst)} marked ${fit.worst.label.toLowerCase()} did.`,
      link: SALES,
    });
  }

  const chance = gap(outreach.chances);
  // Only worth saying when the checks are right: a better score did get more replies.
  if (chance && chance.best.id !== "low" && chance.worst.id !== "high") {
    out.push({
      id: "chance",
      title: `Get each message to a ${chance.best.label.toLowerCase()} before you send it`,
      why: `${of(chance.best)} messages with a ${chance.best.label.toLowerCase()} got an answer. ${of(chance.worst)} with a ${chance.worst.label.toLowerCase()} did.`,
      link: SALES,
    });
  }

  const tool = toolGap(posts.tools);
  if (tool) {
    out.push({
      id: "tool",
      title: `Post more on ${CATALOG[tool.best.tool].name}`,
      why: `${tool.best.tracked} posts there brought ${tool.best.clicks} clicks. ${tool.worst.tracked} on ${CATALOG[tool.worst.tool].name} brought ${tool.worst.clicks}.`,
    });
  }

  const noLink = posts.sent - posts.tracked;
  if (noLink > 0 && noLink >= posts.tracked) {
    out.push({
      id: "no_link",
      title: "Put a link in more of your posts",
      why: `${noLink} of ${posts.sent} went out without one, so nobody could click and nothing could be counted.`,
      link: { href: "/app/launches", label: "Check your launch link" },
    });
  }

  if (all.written < ENOUGH) {
    out.push({
      id: "more_people",
      title: `Write to ${ENOUGH - all.written} more ${ENOUGH - all.written === 1 ? "person" : "people"}`,
      why:
        all.written === 0
          ? "Nobody has been written to from Sales yet, so there is no reply rate to show."
          : `You wrote to ${people(all.written)} so far. Below ${ENOUGH}, one reply more or less changes everything, so a percentage would mislead you.`,
      link: SALES,
    });
  }
  return out;
}

/** The same numbers and advice for Ask Claude, so the chat and the page never disagree. */
export function successForChat(numbers: SuccessNumbers, followUpsDue: number) {
  const { outreach, posts } = numbers;
  const short = (groups: Group[]) => groups.map((g) => ({ group: g.label, written_to: g.written, replied: g.replied, reply_rate_percent: g.rate }));
  return {
    outreach: {
      written_to: outreach.all.written,
      replied: outreach.all.replied,
      reply_rate_percent: outreach.all.rate,
      written_to_lately_and_may_still_answer: outreach.mayStillAnswer,
      customers: outreach.customers,
      by_channel: short(outreach.channels),
      by_fit: short(outreach.fits),
      by_message_score: short(outreach.chances),
      by_product: short(outreach.products),
      replies_to_the_first_message: outreach.repliedAfter.first,
      replies_after_a_follow_up: outreach.repliedAfter.followUp,
    },
    posts: {
      sent: posts.sent,
      with_a_link_to_count: posts.tracked,
      clicks: posts.clicks,
      by_tool: posts.tools.map((t) => ({ tool: CATALOG[t.tool].name, sent: t.sent, with_a_link: t.tracked, clicks: t.clicks, clicks_per_post: t.perPost })),
    },
    advice: adviceFor(numbers, followUpsDue).map((a) => `${a.title}. ${a.why}`),
  };
}
