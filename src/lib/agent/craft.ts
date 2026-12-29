import type { ActionKind, IntegrationId } from "../types";

/**
 * What works on each tool, for the planner and the writer. Checked in December 2026 against:
 * - X and LinkedIn links: buffer.com/resources/links-on-x and buffer.com/resources/data-linkedin-links
 * - Product Hunt fields and rules: producthunt.com/launch/preparing-for-launch
 * - Reddit: support.reddithelp.com/hc/en-us/articles/360043504051-Spam
 * - Mailchimp subject lines: mailchimp.com/help/best-practices-for-email-subject-lines
 */

/** How often to use a tool and what it is good for, in the plan. */
const PLAN_CRAFT: Partial<Record<IntegrationId, string>> = {
  x: "Two to four posts a week. Most should stand on their own and earn replies, because posts with a link reach far fewer people. Keep links for the moments you ask people to try it.",
  linkedin: "One or two founder posts a week, each a real moment, lesson or result the audience recognises.",
  facebook: "One or two posts a week, written for the people who already follow the Page or know the founder.",
  instagram: "One or two a week. A post carries one clear message in its picture. A reel shows the product solving one problem.",
  tiktok: "One or two short videos a week the founder can film alone on a phone in under 20 minutes. Show the problem and the product working, not a talk about features.",
  reddit: "At most one post a week, each for a different community where this audience already asks about the problem. Useful on its own first. Name the kind of community in the brief.",
  gmail: "Usually the fastest way to the first users. Personal notes to people on the contact list, in small batches: a first note, then one follow up that adds something new.",
  mailchimp: "One newsletter every week or two with one useful story and one thing to do.",
  product_hunt: "One listing, once. Plan the prep that makes it work: a first comment, three gallery images, and telling people it is coming. Never plan to ask for upvotes, it breaks their rules.",
};

/** The plan never needs more than this many of these, whatever Claude suggests. */
export const MAX_PER_PLAN: Partial<Record<IntegrationId, number>> = { product_hunt: 1, hacker_news: 1, reddit: 4 };

export function planCraft(id: IntegrationId): string {
  return PLAN_CRAFT[id] ?? "";
}

/** The bar every draft has to clear, whatever the tool. */
export const DRAFT_BAR = [
  "Before you answer, check your draft and rewrite it if any answer is no:",
  "- Would a busy stranger from this audience stop at the first line?",
  "- Does it use at least one concrete detail from the launch details, so it could not be about another product?",
  "- Is there one clear next step that brings the goal closer, and only one?",
  "- Would a person really say it out loud? Cut openings like Excited to announce, Introducing, In today's world and Are you tired of.",
  "Pick an angle that works with the facts you have, so the person rarely has to fill in a placeholder.",
].join("\n");

const CLIP_CRAFT = [
  "It has to be filmable by one person with a phone in under 20 minutes. No actors, sets or stock footage. 15 to 35 seconds.",
  "The hook is said out loud and shown as text in the first two seconds. It names the viewer's problem in their words, or shows the end result first.",
  "Each shot is one line: what the camera or screen shows, then the exact words said or shown, in quotes. Four to seven shots. The product is working on screen by the third.",
  "The last shot says the one thing to do next.",
  "The caption opens with the words this audience would search for, then one line on what to do. Links in captions cannot be tapped, so say the link is in the bio and do not write [link].",
].join("\n");

const DRAFT_CRAFT: Partial<Record<IntegrationId, Partial<Record<ActionKind, string>>>> = {
  x: {
    post: [
      "One idea. The first line is a concrete result, a sharp observation, or the problem said the way the reader says it. Do not open with the product name.",
      "Short lines with an empty line between thoughts. Plain words.",
      "Posts with a link reach far fewer people on X. Use [link] only when the brief asks people to try, sign up or visit. Otherwise leave it out and end on something worth replying to.",
    ].join("\n"),
  },
  linkedin: {
    post: [
      "Only the first two lines show before See more, so the most specific sentence goes first.",
      "First person, as the founder. 80 to 200 words. One or two sentences per paragraph.",
      "Tell one true moment: what was broken, what changed, and what the reader can use today even if they never buy.",
      "End with one next step. When it asks people to try it, put [link] alone on the last line.",
    ].join("\n"),
  },
  facebook: {
    post: [
      "Write the way a person talks to people they know. 40 to 100 words.",
      "Start with the reader's situation, then what helps, then one question or one next step.",
      "When it asks people to try it, put [link] alone on the last line.",
    ].join("\n"),
  },
  instagram: {
    post: [
      "The picture carries the message and the caption adds to it. Only the first line or so shows before More, so make it a full thought.",
      "40 to 120 words in short lines. End with one next step: save it, send it to someone, or the link in the bio.",
      "Links in captions cannot be tapped, so do not write [link].",
    ].join("\n"),
    clip: CLIP_CRAFT,
  },
  tiktok: { clip: CLIP_CRAFT },
  youtube: { clip: CLIP_CRAFT },
  reddit: {
    listing: [
      "Write as the person who built it, and say so in the first few lines. Redditors remove ads.",
      "Most of the post must help someone who never clicks: what you learned, how you did it, a mistake, or an honest question. Mention the product once, late.",
      "The title is specific and plain, under 120 characters, with no product name and no hype.",
      "Use [link] at most once, near the end. Finish with a real question you want answered.",
      "Never ask for upvotes and never pretend to be a customer.",
    ].join("\n"),
  },
  product_hunt: {
    listing: [
      "title is only the product name, under 40 characters.",
      "tagline is under 60 characters and says exactly what it does. Someone who reads only the name and tagline must know what the product is.",
      "body is the description, under 500 characters: the value first, then the features that deliver it, and who it is for.",
      "firstComment is the maker comment, 80 to 180 words, like a person and not a press release: who you are, the problem that made you build it, how it works, what is different, any offer in the launch details, and one specific question asking for feedback.",
      "Never ask for upvotes or support. It breaks Product Hunt's rules.",
    ].join("\n"),
  },
  gmail: {
    email: [
      "50 to 110 words. The subject is two to six plain words, like a note from someone they know.",
      "The first sentence is about them, from their note or company. If nothing is known, say in plain words why you are writing to them.",
      "Then one reason this helps them, and one small ask they can answer in a line. [link] at most once.",
      "No bullet lists. No I hope this finds you well, no just checking in, no quick question. Every email is different.",
    ].join("\n"),
  },
  mailchimp: {
    newsletter: [
      "subject: at most 9 words and 60 characters, at most one emoji.",
      "previewText adds something new and does not repeat the subject.",
      "body: 120 to 220 words. One useful story or one thing to use today, not a list of news. Then one next step with [link] alone on its own line.",
    ].join("\n"),
  },
};

/** How to write for this tool, or nothing when it has no rules of its own. */
export function draftCraft(id: IntegrationId, kind: ActionKind): string {
  // Every inbox reads the same way.
  const key = kind === "email" ? "gmail" : id;
  return DRAFT_CRAFT[key]?.[kind] ?? "";
}
