import type { LaunchType } from "./types";

/** Client safe descriptions of each launch type. */
export const LAUNCH_TYPE_INFO: Record<LaunchType, { label: string; description: string }> = {
  product: { label: "Product launch", description: "A new product or company going live." },
  feature: { label: "Feature release", description: "A big update for the people who already use you." },
  event: { label: "Event or webinar", description: "Get people to show up, then follow up." },
  app: { label: "App release", description: "A mobile app going live on the App Store and Google Play." },
  funding: { label: "Funding news", description: "Announce a raise to press, customers and future hires." },
};

/** What the agent should optimize for with each type, used in Claude's planning prompt. */
export const LAUNCH_TYPE_GUIDANCE: Record<LaunchType, string> = {
  product:
    "Build anticipation two to three weeks out, line up early access and launch sites like Product Hunt and Hacker News, then concentrate the announcement on launch day across every tool and follow up for a week.",
  feature:
    "Existing users matter most. Tease it a few days before, announce it clearly with what changed and why, teach people how to use it, and measure adoption.",
  event:
    "Drive registrations early, send reminders the week and the day before, make the day itself easy to join, then send the recording and a clear next step.",
  app: "Recruit beta testers first, prepare store listings and preview clips, push downloads on launch day, then ask happy users for reviews.",
  funding:
    "Brief press under embargo a week before, tell the team and customers first, publish the story and founder post on announcement day, and use the moment to hire.",
};
