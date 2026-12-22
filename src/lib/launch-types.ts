import type { LaunchType } from "./types";

/** A growth push plans this many days at a time, then Claude plans the next stretch. */
export const GROWTH_DAYS = 28;

/** Client safe descriptions of each launch type. */
export const LAUNCH_TYPE_INFO: Record<LaunchType, { label: string; description: string }> = {
  product: { label: "Product launch", description: "A new product or company going live." },
  relaunch: { label: "Relaunch", description: "Already live and launching again, like coming back to Product Hunt with a new version." },
  growth: { label: "Growth push", description: "Already live? Claude keeps getting it in front of people, four weeks at a time." },
  feature: { label: "Feature release", description: "A big update for the people who already use you." },
  event: { label: "Event or webinar", description: "Get people to show up, then follow up." },
  app: { label: "App release", description: "A mobile app going live on the App Store and Google Play." },
  funding: { label: "Funding news", description: "Announce a raise to press, customers and future hires." },
};

/** What the agent should optimize for with each type, used in Claude's planning prompt. */
export const LAUNCH_TYPE_GUIDANCE: Record<LaunchType, string> = {
  product:
    "Build anticipation two to three weeks out, line up early access and launch sites like Product Hunt and Hacker News, then concentrate the announcement on launch day across every tool and follow up for a week.",
  relaunch:
    "The product is already live and launching again. Lead with what is new since people last saw it and why it matters now. Tell existing users the date first and ask them to show up on the day, win back people who tried it before, line up launch sites like Product Hunt and Hacker News, then concentrate the announcement on relaunch day across every tool and follow up for a week.",
  growth:
    "The product is already live, so there is no launch day. Day 0 starts a four week distribution push. Spread steady work across all four weeks instead of one big day: a few public posts a week on each social tool, each with a fresh angle such as a customer result, a practical tip, a behind the scenes look or a lesson learned; personal outreach emails to the contact list in small weekly batches; helpful posts in the communities where the audience already asks about this problem; listings on directories, review and comparison sites; an article or newsletter each week; and asks for reviews, referrals and testimonials from people already using it. Each week should build on what worked the week before.",
  feature:
    "Existing users matter most. Tease it a few days before, announce it clearly with what changed and why, teach people how to use it, and measure adoption.",
  event:
    "Drive registrations early, send reminders the week and the day before, make the day itself easy to join, then send the recording and a clear next step.",
  app: "Recruit beta testers first, prepare store listings and preview clips, push downloads on launch day, then ask happy users for reviews.",
  funding:
    "Brief press under embargo a week before, tell the team and customers first, publish the story and founder post on announcement day, and use the moment to hire.",
};
