import { z } from "zod";
import { claudeProblem, hasClaude, templatesAllowed } from "../config";
import type { Launch, Workspace } from "../db/schema";
import { newId } from "../ids";
import { LAUNCH_TYPE_INFO } from "../launch-types";
import { formatDay } from "../time";
import type { LaunchType, PrepKit } from "../types";
import { LimitError } from "../billing/usage";
import { askStructured, ClaudeUnavailableError, WRITING_RULES } from "./claude";
import { productFacts } from "./product";

/**
 * The launch prep kit: everything a team settles before the first post goes out.
 * Positioning, the messages every post repeats, answers to the questions people
 * will ask, who to reach out to and why, and the assets to have ready.
 */

const schema = z.object({
  positioning: z.object({
    oneLiner: z.string().describe("One sentence: what it is and who it is for."),
    tagline: z.string().describe("Under 60 characters, for listings and bios."),
    shortDescription: z.string().describe("About 50 words, for directories and short bios."),
    longDescription: z.string().describe("About 150 words, for the landing page or press."),
  }),
  messages: z.array(z.string()).describe("Three to five key messages every post and email should repeat."),
  faq: z.array(z.object({ q: z.string(), a: z.string() })).describe("Six questions people will ask on launch day, with short answers."),
  outreach: z
    .array(
      z.object({
        who: z.string().describe("A kind of person or outlet, never an invented name."),
        why: z.string().describe("Why they would care."),
        where: z.string().describe("Where to find them."),
        ask: z.string().describe("The one thing to ask them for."),
      }),
    )
    .describe("Six to eight groups worth contacting before launch day."),
  assets: z.array(z.object({ item: z.string(), spec: z.string() })).describe("Eight to twelve assets to prepare, each with size or format."),
});

export async function buildPrepKit(workspace: Workspace, launch: Launch): Promise<PrepKit> {
  const base = { generatedAt: new Date().toISOString() };
  if (!hasClaude()) {
    if (templatesAllowed()) return { ...base, ...templateKit(launch) };
    throw new ClaudeUnavailableError(claudeProblem() ?? undefined);
  }

  let out;
  try {
    out = await askStructured({
    workspaceId: launch.workspaceId,
    feature: "prep",
    system: [`You are Claude, preparing a launch for ${workspace.name}. A person reviews everything you write.`, WRITING_RULES, workspace.voice ? `House voice: ${workspace.voice}` : ""]
      .filter(Boolean)
      .join("\n"),
    prompt: [
      `Write the launch prep kit for this ${LAUNCH_TYPE_INFO[launch.type].label.toLowerCase()}.`,
      `Name: ${launch.name}`,
      `What is launching: ${launch.product}`,
      `Audience: ${launch.audience}`,
      `Goal: ${launch.goal}`,
      `Launch date: ${formatDay(launch.launchDate)}`,
      launch.link ? `Link: ${launch.link}` : "",
      ...productFacts(launch),
      "For outreach, name kinds of people and outlets (for example: newsletter writers covering X), never specific people or publications you are unsure exist.",
    ]
      .filter(Boolean)
      .join("\n"),
    schema,
    maxTokens: 12_000,
    effort: "medium",
  });
  } catch (err) {
    if (templatesAllowed() && (err instanceof ClaudeUnavailableError || err instanceof LimitError)) return { ...base, ...templateKit(launch) };
    throw err;
  }
  return {
    ...base,
    by: "claude",
    positioning: out.positioning,
    messages: out.messages.slice(0, 6),
    faq: out.faq.slice(0, 10),
    outreach: out.outreach.slice(0, 10),
    assets: out.assets.slice(0, 15).map((a) => ({ id: newId("ast"), item: a.item, spec: a.spec, done: false })),
  };
}

/** Starter kit used when Claude is not connected. */
function templateKit(launch: Launch): Omit<PrepKit, "generatedAt"> {
  const name = launch.name.trim();
  const audience = launch.audience.trim().replace(/[.!]+$/, "");
  const product = launch.product.trim();
  const firstSentence = product.split(/(?<=[.!?])\s/)[0] ?? product;
  return {
    by: "template",
    positioning: {
      oneLiner: `${name} helps ${audience}. ${firstSentence}`,
      tagline: firstSentence.slice(0, 60),
      shortDescription: `${name}: ${product}`.slice(0, 320),
      longDescription: `${product}\n\nWe built ${name} for ${audience}. [Why now: the problem you saw and what changed.]\n\n[How it works in three steps.]\n\nAvailable ${formatDay(launch.launchDate)}: [link]`,
    },
    messages: [
      `${name} is built for ${audience}.`,
      "[The main problem it removes.]",
      "[The one result people get in their first week.]",
      "[Why it is different from what they use today.]",
    ],
    faq: [
      { q: `What is ${name}?`, a: firstSentence },
      { q: "Who is it for?", a: `${audience}.` },
      { q: "How much does it cost?", a: "[Pricing.]" },
      { q: "How is it different from what I use now?", a: "[Your answer.]" },
      { q: "How do I get started?", a: "[Steps.] [link]" },
      { q: "Is my data safe?", a: "[Your answer.]" },
    ],
    outreach: OUTREACH[launch.type],
    assets: ASSETS[launch.type].map(([item, spec]) => ({ id: newId("ast"), item, spec, done: false })),
  };
}

const COMMON_OUTREACH: PrepKit["outreach"] = [
  { who: "Your first users and beta testers", why: "They already care and can vouch for it.", where: "Your contact list and signups", ask: "Try it on launch day and share an honest reaction." },
  { who: "Friends and advisors with an audience", why: "Warm intros spread further than cold posts.", where: "Your network", ask: "Share the launch post on the day." },
  { who: "Newsletter writers covering your space", why: "Newsletters reach readers who already want this topic.", where: "Search the topic plus newsletter", ask: "A short mention or a review copy." },
  { who: "Communities where your audience gathers", why: "Launch day traffic often starts in a single community.", where: "Slack, Discord, Reddit and forums for your audience", ask: "Permission to share, then a helpful post." },
];

const OUTREACH: Record<LaunchType, PrepKit["outreach"]> = {
  growth: [
    { who: "People already using it", why: "Happy users bring the next users.", where: "Your user list", ask: "A review, a quote or an intro to one friend who has the same problem." },
    COMMON_OUTREACH[2]!,
    COMMON_OUTREACH[3]!,
    { who: "Directories and comparison sites", why: "People shopping for a tool search there.", where: "Directories and review sites for your category", ask: "List the product, or update the listing." },
  ],
  product: [...COMMON_OUTREACH, { who: "Product Hunt hunters and makers", why: "Early upvotes and comments shape the day.", where: "Product Hunt", ask: "Check it out at launch time and leave feedback." }],
  feature: [...COMMON_OUTREACH.slice(0, 2), { who: "Customers who asked for this feature", why: "They will use it first and talk about it.", where: "Support tickets and feature requests", ask: "Try it and reply with feedback." }],
  relaunch: [
    { who: "People already using it", why: "They saw the old version and can say what got better.", where: "Your user list", ask: "Show up on relaunch day and share what changed for them." },
    { who: "People who tried it before and left", why: "The new version may fix what made them leave.", where: "Past signups", ask: "Give the new version another look." },
    ...COMMON_OUTREACH.slice(1),
    { who: "Product Hunt hunters and makers", why: "Early upvotes and comments shape the day.", where: "Product Hunt", ask: "Check it out at launch time and leave feedback." },
  ],
  event: [...COMMON_OUTREACH, { who: "Speakers and partners", why: "Each one brings their own audience.", where: "Your speaker list", ask: "Share the event with their followers." }],
  app: [...COMMON_OUTREACH, { who: "App reviewers and app list curators", why: "Reviews drive early downloads.", where: "App review sites and blogs", ask: "Review the app or include it in a roundup." }],
  funding: [{ who: "Reporters covering startups and your sector", why: "Funding news is a press story.", where: "Bylines on recent funding stories", ask: "Cover the announcement under embargo." }, ...COMMON_OUTREACH.slice(0, 2), { who: "Candidates you want to hire", why: "Funding news is your best hiring moment.", where: "Your hiring pipeline", ask: "Look at the open roles." }],
};

const COMMON_ASSETS: [string, string][] = [
  ["Logo", "Square PNG, 512 by 512, plus a transparent version"],
  ["Social share image", "1200 by 630 PNG for link previews"],
  ["Hero screenshot", "1600 by 900, the one screen that explains it"],
  ["Demo video", "30 to 60 seconds, captions on"],
  ["Vertical clip", "1080 by 1920, 15 to 30 seconds for Reels, TikTok and Shorts"],
  ["Landing page", "Headline, how it works, call to action, live on launch morning"],
  ["Founder photo", "Square, good light, for press and posts"],
  ["Press kit page", "Logo, screenshots, short description, contact email"],
];

const ASSETS: Record<LaunchType, [string, string][]> = {
  growth: [
    ["Customer quotes", "Three short quotes with names and permission"],
    ["Results screenshot", "1600 by 900, a real number or outcome"],
    ["Social share image", "1200 by 630 PNG for link previews"],
    ["Short demo", "30 to 60 seconds, captions on"],
    ["Directory listing copy", "One line, a short description and three screenshots"],
  ],
  product: [...COMMON_ASSETS, ["Product Hunt gallery", "1270 by 760 images, three to five"], ["Pricing page", "Final prices live before launch"]],
  relaunch: [...COMMON_ASSETS, ["Before and after", "Two images that show what changed"], ["Product Hunt gallery", "1270 by 760 images, three to five"]],
  feature: [["Feature screenshot", "1600 by 900"], ["Short demo", "15 to 30 seconds"], ["Changelog entry", "What changed and how to use it"], ["Help article", "Step by step guide"]],
  event: [["Event banner", "1600 by 900 plus 1080 by 1080"], ["Registration page", "Date, time zone, agenda, sign up form"], ["Speaker cards", "1080 by 1080 per speaker"], ["Slides", "Final deck one day before"]],
  app: [...COMMON_ASSETS, ["App Store screenshots", "Every required device size"], ["Store listing copy", "Title, subtitle, description, keywords"]],
  funding: [["Press release", "One page with quotes and boilerplate"], ["Founder photos", "High resolution, landscape and square"], ["Logo pack", "PNG and SVG"], ["Blog post", "The story behind the round"]],
};
