import { firstName } from "../contacts";
import type { Launch, Task } from "../db/schema";
import { CATALOG } from "../integrations/catalog";
import { addDays, formatDay } from "../time";
import type { ActionKind, ActionPayload, ChecklistItem, Contact, IntegrationId, LaunchType } from "../types";

/**
 * Starter playbooks and their copy, one per launch type. Claude plans and writes
 * when an API key is set; these keep every part of the product working without one.
 */

type Brief = Pick<Launch, "name" | "product" | "audience" | "goal" | "launchDate" | "type">;

type Ctx = { name: string; product: string; audience: string; goal: string; day: string };

function ctx(launch: Brief): Ctx {
  return {
    name: launch.name.trim(),
    product: sentence(launch.product),
    audience: midSentence(launch.audience.trim().replace(/[.!]+$/, "")),
    goal: launch.goal.trim().replace(/[.!]+$/, ""),
    day: formatDay(launch.launchDate),
  };
}

function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/** "Finance leads" becomes "finance leads", but "B2B founders" stays as written. */
function midSentence(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text;
}

/** First clause of the product description, for short slots like a tagline. */
function short(text: string, max: number): string {
  const first = text.split(/(?<=[.!?])\s/)[0]!.replace(/[.!?]$/, "");
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 10)).trim();
}

export type RawTask = { offsetDays: number; time: string; channel: IntegrationId; kind: ActionKind; title: string; brief: string; why?: string };

const SOCIAL: IntegrationId[] = ["x", "threads", "bluesky", "mastodon"];
const SOCIAL_ALL: IntegrationId[] = ["x", "threads", "bluesky", "mastodon", "linkedin", "facebook", "pinterest"];
const TEAM: IntegrationId[] = ["slack", "teams"];
const COMMUNITY: IntegrationId[] = ["discord", "telegram"];
const CLIPS: IntegrationId[] = ["instagram", "tiktok", "youtube"];
const BLOGS: IntegrationId[] = ["wordpress", "devto", "medium"];
const EMAIL: IntegrationId[] = ["gmail"];

type Entry = [offset: number, time: string, channels: IntegrationId[], kind: ActionKind, title: string, brief: string];

function expand(entries: Entry[]): RawTask[] {
  return entries.flatMap(([offsetDays, time, channels, kind, title, brief]) =>
    channels.map((channel) => ({ offsetDays, time, channel, kind, title, brief })),
  );
}

export function playbook(launch: Brief): RawTask[] {
  const c = ctx(launch);
  switch (launch.type) {
    case "growth":
      return expand([
        [0, "10:00", TEAM, "message", "Growth push kickoff", `Share the four week goal (${c.goal}) and who owns posts, outreach and replies.`],
        ...[0, 1, 2, 3].flatMap((w): Entry[] => [
          [w * 7 + 1, "09:00", SOCIAL_ALL, "post", `Week ${w + 1}: customer result`, `A real result someone got with ${c.name}, told for ${c.audience}.`],
          [w * 7 + 2, "10:00", EMAIL, "email", `Week ${w + 1}: outreach`, `A personal note to each contact about the problem ${c.name} solves, with one clear way to try it.`],
          [w * 7 + 3, "09:00", SOCIAL, "post", `Week ${w + 1}: practical tip`, `One tip ${c.audience} can use today, and where ${c.name} helps.`],
          [w * 7 + 4, "18:00", COMMUNITY, "message", `Week ${w + 1}: community`, `Answer a question ${c.audience} often ask and share what you learned building ${c.name}.`],
          [w * 7 + 5, "09:00", w % 2 === 0 ? ["mailchimp"] : BLOGS, w % 2 === 0 ? "newsletter" : "article", `Week ${w + 1}: ${w % 2 === 0 ? "newsletter" : "article"}`, `What is new with ${c.name} and one lesson worth sharing with ${c.audience}.`],
          [w * 7 + 6, "16:00", TEAM, "message", `Week ${w + 1} recap`, "What worked this week, numbers against the goal, and what to do more of next week."],
        ]),
      ]);
    case "feature":
      return expand([
        [-7, "10:00", TEAM, "message", "Feature kickoff", `Share the release date ${c.day}, the goal (${c.goal}) and owners for docs, support and posts.`],
        [-5, "10:00", EMAIL, "email", "Beta invite", `Invite each contact to try ${c.name} early and reply with feedback.`],
        [-3, "12:00", CLIPS, "clip", "Sneak peek clip", `A 15 second look at ${c.name} doing its job.`],
        [-2, "09:00", SOCIAL_ALL, "post", "Sneak peek", `Tease what changes for ${c.audience} on ${c.day}.`],
        [-1, "17:00", TEAM, "message", "Release checklist", "Checklist for release day: rollout, docs, support replies, posts."],
        [0, "08:00", SOCIAL_ALL, "post", "Feature announcement", `Announce ${c.name}: what changed, why it matters, how to try it.`],
        [0, "08:30", ["mailchimp"], "newsletter", "Feature newsletter", `Tell subscribers what is new and how to use it.`],
        [0, "08:30", EMAIL, "email", "It is live", `Tell each contact ${c.name} is live, with one clear way to try it.`],
        [0, "09:00", COMMUNITY, "message", "Feature is live", "Announce the feature to the community and ask for feedback."],
        [0, "09:00", BLOGS, "article", "Changelog article", `Explain what ${c.name} does, why you built it and how to start.`],
        [0, "09:30", TEAM, "message", "Release day callout", "We are live. Watch feedback and support, share wins."],
        [2, "10:00", SOCIAL, "post", "Tip of the day", `One practical tip for getting the most out of ${c.name}.`],
        [5, "10:00", TEAM, "message", "Adoption recap", "Recap adoption so far against the goal and next steps."],
      ]);
    case "event":
      return expand([
        [-21, "10:00", TEAM, "message", "Event kickoff", `Share the event date ${c.day}, the goal (${c.goal}) and owners.`],
        [-14, "10:00", EMAIL, "email", "Save the date", `Personal invite to each contact with what they will get from attending.`],
        [-14, "11:00", ["google_calendar"], "event", "Event invite", "Calendar invite for the event with the joining details."],
        [-14, "09:00", SOCIAL_ALL, "post", "Event announcement", `Announce the event for ${c.audience} with how to register.`],
        [-10, "18:00", COMMUNITY, "message", "Event announcement", "Invite the community and say how to register."],
        [-7, "09:00", ["mailchimp"], "newsletter", "Event invitation newsletter", "Invite subscribers with the agenda and registration link."],
        [-7, "12:00", CLIPS, "clip", "Speaker teaser clip", "A short teaser of what attendees will learn."],
        [-3, "09:00", SOCIAL_ALL, "post", "Three days to go", "Countdown post with the one reason to attend."],
        [-1, "09:00", EMAIL, "email", "See you tomorrow", "Reminder to each contact with the time and how to join."],
        [-1, "17:00", TEAM, "message", "Run of show", "Run of show for tomorrow: who hosts, who moderates, who posts."],
        [0, "08:00", SOCIAL_ALL, "post", "Today: join us", "Day of post with the time and link."],
        [0, "08:00", COMMUNITY, "message", "Starting today", "Remind the community the event is today."],
        [1, "10:00", EMAIL, "email", "Thanks for coming", "Thank each contact, share the recording and one next step."],
        [1, "10:00", SOCIAL_ALL, "post", "Recording is up", "Share the recording for people who missed it."],
        [3, "10:00", TEAM, "message", "Event recap", "Recap attendance against the goal and follow ups."],
      ]);
    case "app":
      return expand([
        [-21, "10:00", TEAM, "message", "Release kickoff", `Share the release date ${c.day}, the goal (${c.goal}) and owners for store listings, posts and support.`],
        [-14, "10:00", EMAIL, "email", "Beta tester invite", "Invite each contact to the beta and ask for honest feedback."],
        [-14, "09:00", SOCIAL, "post", "Coming soon", `Tease the app for ${c.audience} and invite beta testers.`],
        [-10, "10:00", ["product_hunt"], "listing", "Product Hunt listing", "Prepare the listing so it can be scheduled for launch day."],
        [-7, "12:00", CLIPS, "clip", "App preview clip", "A 20 second screen recording of the core flow."],
        [-7, "18:00", COMMUNITY, "message", "Beta feedback call", "Ask the community for beta feedback before launch."],
        [-3, "09:00", ["linkedin"], "post", "Why we built the app", "Founder post on why this app needed to exist."],
        [-1, "17:00", TEAM, "message", "Release eve checklist", "Checklist: store status, links, posts, support."],
        [0, "08:00", SOCIAL_ALL, "post", "App launch announcement", "Announce the app with what it does and where to download it."],
        [0, "08:30", EMAIL, "email", "Download it today", "Tell each contact the app is live with the download link."],
        [0, "08:30", COMMUNITY, "message", "The app is live", "Announce the app to the community with download links."],
        [0, "09:00", ["mailchimp"], "newsletter", "App launch newsletter", "Tell subscribers the app is out and what it does."],
        [0, "09:00", TEAM, "message", "Launch day callout", "We are live. Watch reviews, crashes and support."],
        [0, "12:00", CLIPS, "clip", "Launch day clip", "The app in action in under 30 seconds."],
        [2, "10:00", EMAIL, "email", "Ask for a review", "Ask happy contacts for an App Store or Google Play review."],
        [2, "10:00", SOCIAL, "post", "Thank you", "Thank early users and share the download link."],
        [5, "10:00", TEAM, "message", "Launch recap", "Recap downloads, reviews and next steps."],
      ]);
    case "funding":
      return expand([
        [-10, "10:00", TEAM, "message", "Announcement kickoff", `Share the announcement date ${c.day}, the story and owners for press, posts and hiring.`],
        [-7, "10:00", EMAIL, "email", "Embargoed press note", `Brief each journalist under embargo until ${c.day}.`],
        [-5, "11:00", ["google_calendar"], "event", "Press briefing calls", "Short briefing calls with journalists before the announcement."],
        [-1, "17:00", TEAM, "message", "Announcement eve checklist", "Checklist: press timing, posts, website, hiring page."],
        [0, "07:00", BLOGS, "article", "Funding announcement post", "The story: why now, what the money is for, what comes next."],
        [0, "08:00", ["linkedin"], "post", "Founder announcement", "Founder post thanking the team, customers and investors."],
        [0, "08:00", SOCIAL, "post", "Funding announcement", "Short announcement with a link to the full story."],
        [0, "08:30", EMAIL, "email", "Thank you to supporters", "Personal thank you to each customer and partner."],
        [0, "09:00", ["mailchimp"], "newsletter", "Funding newsletter", "Tell subscribers the news and what it means for them."],
        [0, "09:00", COMMUNITY, "message", "Big news", "Share the news with the community first hand."],
        [0, "09:30", TEAM, "message", "Announcement day callout", "We are live. Watch press, replies and applicants."],
        [1, "10:00", ["linkedin"], "post", "We are hiring", "Use the moment to share open roles."],
        [3, "10:00", TEAM, "message", "Announcement recap", "Recap coverage, inbound and hiring interest."],
      ]);
    case "product":
    default:
      return expand([
        [-21, "10:00", TEAM, "message", "Team kickoff", `Kick off with the team: launch date ${c.day}, the goal (${c.goal}), and owners for each channel.`],
        [-14, "09:00", ["linkedin"], "post", "Founder note on the problem", `In the founder's voice, name the problem ${c.audience} live with and hint that something is coming on ${c.day}. No reveal yet.`],
        [-14, "09:30", SOCIAL, "post", "Teaser post", `Short teaser for ${c.audience}: something new lands ${c.day}. Build curiosity without naming features.`],
        [-12, "10:00", EMAIL, "email", "Early access invite", `Personal note to each contact offering early access to ${c.name} before ${c.day}. Ask for a reply to get in.`],
        [-12, "11:00", ["google_calendar"], "event", "Launch day war room", "Book a team block on launch day morning to watch signups and reply to people fast."],
        [-10, "10:00", ["product_hunt"], "listing", "Product Hunt listing", "Prepare the listing so it can be scheduled for launch day."],
        [-7, "18:00", COMMUNITY, "message", "Community heads up", "Tell the community the launch date and what they get on day one."],
        [-7, "12:00", ["instagram"], "clip", "Behind the scenes clip", `A 20 second look at the team building ${c.name}.`],
        [-5, "12:00", ["tiktok", "youtube"], "clip", "The problem in 15 seconds", `Show the pain ${c.audience} feel today, then tease that a fix lands ${c.day}.`],
        [-3, "09:00", SOCIAL, "post", "Three days to go", `Countdown post with one concrete reason ${c.audience} will care.`],
        [-3, "09:00", ["linkedin"], "post", "Why now", `Why this matters to ${c.audience} right now and what changes on ${c.day}.`],
        [-2, "10:00", ["google_calendar"], "event", "Partner preview call", "Invite contacts to a short walkthrough before launch."],
        [-1, "09:00", EMAIL, "email", "Tomorrow reminder", `Short personal reminder to each contact that ${c.name} goes live tomorrow.`],
        [-1, "17:00", TEAM, "message", "Launch eve checklist", "Checklist for tomorrow: who posts where, who answers questions, where to report problems."],
        [0, "07:00", BLOGS, "article", "Launch article", `The launch story: the problem, what ${c.name} does, and how to try it.`],
        [0, "08:00", SOCIAL_ALL, "post", "Launch announcement", `${c.name} is live. What it does for ${c.audience} and where to try it.`],
        [0, "08:00", ["hacker_news"], "listing", "Show HN post", "A Show HN post written by the builder, with what is interesting technically."],
        [0, "08:30", EMAIL, "email", "We are live", `Tell each contact ${c.name} is live today, with one clear next step.`],
        [0, "08:30", COMMUNITY, "message", "We are live", "Launch announcement for the community with the link and where to give feedback."],
        [0, "09:00", TEAM, "message", "Launch day callout", "We are live. Remind the team of their roles and where to share wins and problems."],
        [0, "09:00", ["mailchimp"], "newsletter", "Launch newsletter", `Tell subscribers ${c.name} is live and why it matters to them.`],
        [0, "10:00", ["reddit"], "listing", "Reddit post", "A helpful post for the right subreddit, written as a builder sharing their work."],
        [0, "12:00", CLIPS, "clip", "Launch day clip", `${c.name} in action in under 30 seconds.`],
        [1, "10:00", SOCIAL, "post", "Thank you", "Thank everyone who showed up on launch day and invite people who missed it."],
        [1, "18:00", COMMUNITY, "message", "Thank you", "Thank the community and ask what they want next."],
        [3, "10:00", TEAM, "message", "Launch recap", "Recap for the team: what worked, what did not, and next steps toward the goal."],
        [3, "10:00", ["linkedin"], "post", "What we learned", "Honest lessons from launch week for other founders."],
        [5, "10:00", EMAIL, "email", "Follow up", `Friendly check in with each contact on how ${c.name} is working for them.`],
      ]);
  }
}

/** When Gmail is not one of the launch's tools but Outlook or Resend is, email work goes there. */
export function remapChannels(tasks: RawTask[], channels: IntegrationId[]): RawTask[] {
  const instead = channels.includes("gmail") ? undefined : (["outlook", "resend"] as const).find((id) => channels.includes(id));
  return instead ? tasks.map((t) => (t.channel === "gmail" ? { ...t, channel: instead } : t)) : tasks;
}

const CHECKLISTS: Record<LaunchType, string[]> = {
  growth: [
    "Tracking shows where sign ups come from",
    "Landing page headline says who it is for",
    "Onboarding gets people to the first result fast",
    "Five happy users asked for a review or quote",
    "Referral offer set up",
    "Answers ready for the most common questions",
  ],
  product: [
    "Landing page live and tested on mobile",
    "Pricing set",
    "Signup and onboarding tested end to end",
    "Analytics and link tracking working",
    "Press kit: logo, screenshots, one line pitch",
    "Demo video recorded",
    "Product Hunt gallery and maker comment ready",
    "Support inbox and FAQ ready",
    "Launch day roles assigned",
    "Launch day numbers dashboard ready",
  ],
  relaunch: [
    "What changed since the last launch fits in one line",
    "Landing page shows the new version",
    "Existing users told the relaunch date",
    "Signup and onboarding tested end to end",
    "Product Hunt gallery and maker comment updated",
    "Before and after screenshots ready",
    "Answers ready for what is new",
  ],
  feature: [
    "Feature flag ready for rollout",
    "Docs and changelog written",
    "Support team briefed",
    "Screenshots and GIFs captured",
    "In app announcement ready",
    "Rollback plan agreed",
    "Success metric defined",
  ],
  event: [
    "Date, time and timezone confirmed",
    "Registration page live",
    "Speakers confirmed and briefed",
    "Slides ready",
    "Stream or venue tested",
    "Recording plan ready",
    "Follow up offer prepared",
  ],
  app: [
    "App Store and Google Play listings approved",
    "Screenshots and preview video uploaded",
    "Beta feedback reviewed",
    "Crash reporting on",
    "Onboarding and deep links tested",
    "Review prompt in the app",
    "Website download links updated",
  ],
  funding: [
    "Announcement approved by investors",
    "Press release final",
    "Embargo time agreed with press",
    "Founder quotes approved",
    "Website news page ready",
    "Hiring page updated",
    "Team and key customers told first",
    "Social graphics ready",
  ],
};

export function defaultChecklist(type: LaunchType, makeId: () => string): ChecklistItem[] {
  return CHECKLISTS[type].map((label) => ({ id: makeId(), label, done: false, planned: true }));
}

// Copy

const MAX_EMAILS = 25;

export function playbookDraft(launch: Launch, task: Task): ActionPayload[] {
  const c = ctx(launch);
  const phase: Phase = task.offsetDays < 0 ? "before" : task.offsetDays === 0 ? "launch" : "after";

  switch (task.kind) {
    case "post":
      return [{ kind: "post", text: fit(postCopy(task, c, phase), CATALOG[task.channel].limit) }];
    case "message":
      return [{ kind: "message", text: messageCopy(task, c, phase) }];
    case "email": {
      const { subject, body } = emailCopy(task, c, phase);
      const make = (contact: Contact | null): ActionPayload => ({
        kind: "email",
        to: contact?.email ?? "",
        toName: contact?.name ?? "",
        subject,
        body: `${contact ? `Hi ${firstName(contact)},` : "Hi,"}\n\n${body}\n\nBest,\n[Your name]`,
      });
      return launch.contacts.length ? launch.contacts.slice(0, MAX_EMAILS).map(make) : [make(null)];
    }
    case "event":
      return [eventCopy(launch, task, c)];
    case "clip":
      return [clipCopy(task, c, phase)];
    case "listing":
      return [listingCopy(task, c)];
    case "article":
      return [articleCopy(task, c, launch)];
    case "newsletter":
      return [newsletterCopy(task, c, phase)];
  }
}

type Phase = "before" | "launch" | "after";

function fit(text: string, limit?: number): string {
  if (!limit || text.length <= limit) return text;
  return text.slice(0, limit - 1).trimEnd() + "…";
}

function postCopy(task: Task, c: Ctx, phase: Phase): string {
  const compact = task.channel !== "linkedin";
  switch (task.title) {
    case "Founder note on the problem":
      return `For the last few months we have been heads down on a problem ${c.audience} know too well.\n\nOn ${c.day} we will show you what we built. If this is your world, follow along.`;
    case "Teaser post":
      return `Something new for ${c.audience} lands ${c.day}. Stay close.`;
    case "Three days to go":
      return `3 days until ${c.name}. Built for ${c.audience}. ${c.day}.`;
    case "Why now":
      return `Why we are launching ${c.name} now: ${c.audience} deserve better tools for this job.\n\n${c.product}\n\nIt goes live ${c.day}.`;
    case "Launch announcement":
    case "Feature announcement":
    case "App launch announcement":
      return compact
        ? `${c.name} is live. Built for ${c.audience}. Try it today: [link]`
        : `Today we launch ${c.name}.\n\n${c.product}\n\nWe built it for ${c.audience}. If that is you, try it today: [link]\n\nThank you to everyone who helped us get here.`;
    case "Sneak peek":
      return `A first look at what is coming for ${c.audience} on ${c.day}. ${compact ? "" : c.product}`.trim();
    case "Tip of the day":
      return `Getting started with ${c.name}: start with one small workflow and build from there. [link]`;
    case "Event announcement":
      return `Join us on ${c.day}. ${c.product} Save your spot: [link]`;
    case "Today: join us":
      return `Today is the day. ${c.name} starts at [time]. Join here: [link]`;
    case "Recording is up":
      return `Missed ${c.name}? The recording is up: [link]`;
    case "Coming soon":
      return `Our app for ${c.audience} is almost here. Want early access? Join the beta: [link]`;
    case "Why we built the app":
      return `Why we built ${c.name}:\n\n${c.product}\n\nIt goes live on ${c.day}.`;
    case "Founder announcement":
      return `Today we are sharing big news about ${c.name}.\n\n[What we raised and from whom]\n\nThank you to our team, our customers and everyone who believed early. Here is what comes next: [link]`;
    case "Funding announcement":
      return `Big news from ${c.name} today. The full story: [link]`;
    case "We are hiring":
      return `${c.name} is hiring. If you want to build for ${c.audience}, take a look at our open roles: [link]`;
    case "Thank you":
      return `Thank you to everyone who showed up for ${c.name}. If you missed it, here it is: [link]`;
    case "What we learned":
      return `A few days after launching ${c.name}, here is what we learned:\n\n1. [Lesson]\n2. [Lesson]\n3. [Lesson]\n\nIf you build for ${c.audience}, I hope this helps.`;
    default:
      return phase === "launch"
        ? `${c.name} is live. Try it today: [link]`
        : phase === "before"
          ? `${c.name} lands ${c.day}. Built for ${c.audience}.`
          : `Thank you for the support on ${c.name}. [link]`;
  }
}

function messageCopy(task: Task, c: Ctx, phase: Phase): string {
  const team = CATALOG[task.channel].audience === "team";
  switch (task.title) {
    case "Team kickoff":
    case "Feature kickoff":
    case "Event kickoff":
    case "Release kickoff":
    case "Announcement kickoff":
      return `Kickoff: ${c.name} goes out ${c.day}.\n\nGoal: ${c.goal}.\n\nClaude drafts each piece ahead of time and we approve it in the queue. Reply here with the channel you own.`;
    case "Community heads up":
      return `Heads up: ${c.name} launches ${c.day}.\n\n${c.product}\n\nWe will post here first, so keep notifications on.`;
    case "Launch eve checklist":
    case "Release checklist":
    case "Release eve checklist":
    case "Announcement eve checklist":
      return `Checklist for tomorrow, ${c.name}:\n1. Posts approved and scheduled\n2. Emails to contacts go out in the morning\n3. Someone owns replies on each channel\n4. Report problems in this thread\n\nGoal: ${c.goal}.`;
    case "Run of show":
      return `Run of show for ${c.name} tomorrow:\n1. Host: [name]\n2. Moderator: [name]\n3. Posting live: [name]\n4. Backup link if the stream drops: [link]`;
    case "We are live":
    case "Feature is live":
    case "The app is live":
      return `${c.name} is live.\n\n${c.product}\n\nTry it here: [link]\nTell us what you think in this channel.`;
    case "Launch day callout":
    case "Release day callout":
    case "Announcement day callout":
      return `We are live. ${c.name} is out.\n\nOwners, watch your channels and reply fast. Share wins and problems in this thread.\n\nGoal: ${c.goal}.`;
    case "Event announcement":
      return `We are hosting ${c.name} on ${c.day}. ${c.product}\n\nSave your spot: [link]`;
    case "Starting today":
      return `${c.name} is today. Join us here: [link]`;
    case "Beta feedback call":
      return `We are close to launching ${c.name}. If you tried the beta, what should we fix before ${c.day}? Reply here.`;
    case "Big news":
      return `Big news: [the announcement]. You heard it here first. Full story: [link]`;
    case "Thank you":
      return `Thank you for an incredible launch day. What should we build next for ${c.name}? Drop ideas here.`;
    case "Launch recap":
    case "Adoption recap":
    case "Event recap":
    case "Announcement recap":
      return `Recap for ${c.name}\n\nGoal: ${c.goal}\nResult: [numbers]\nWhat worked: [notes]\nWhat did not: [notes]\nNext steps: [owners]`;
    default:
      return team
        ? `${task.title} for ${c.name}.\n\nDate: ${c.day}. Goal: ${c.goal}.\n\nReply here with questions.`
        : phase === "launch"
          ? `${c.name} is live today. Try it here: [link]`
          : `${task.title}: ${c.name}, ${c.day}.`;
  }
}

function emailCopy(task: Task, c: Ctx, phase: Phase): { subject: string; body: string } {
  switch (task.title) {
    case "Early access invite":
      return {
        subject: `Early access to ${c.name}`,
        body: `We launch ${c.name} on ${c.day} and I wanted you to see it first.\n\n${c.product}\n\nIf you want early access, reply to this email and I will set you up this week.`,
      };
    case "Tomorrow reminder":
      return {
        subject: `${c.name} goes live tomorrow`,
        body: `Quick note: ${c.name} goes live tomorrow, ${c.day}.\n\n${c.product}\n\nI will send you the link first thing. Reply with any questions before then.`,
      };
    case "We are live":
    case "It is live":
      return {
        subject: `${c.name} is live`,
        body: `${c.name} is live today.\n\n${c.product}\n\nHere is the link: [link]\n\nIf you try it, I would love to hear what you think.`,
      };
    case "Follow up":
      return {
        subject: `How is ${c.name} working for you?`,
        body: `It has been a few days since ${c.name} launched. How is it working for you?\n\nEven a one line reply helps us a lot.`,
      };
    case "Beta invite":
    case "Beta tester invite":
      return {
        subject: `Want to try ${c.name} before everyone else?`,
        body: `We are opening a small beta for ${c.name} before ${c.day}.\n\n${c.product}\n\nReply and I will send you access. Honest feedback is the only thing I ask for.`,
      };
    case "Save the date":
      return {
        subject: `Save the date: ${c.name}, ${c.day}`,
        body: `We are hosting ${c.name} on ${c.day} and I would love for you to be there.\n\n${c.product}\n\nSave your spot here: [link]`,
      };
    case "See you tomorrow":
      return {
        subject: `Tomorrow: ${c.name}`,
        body: `A quick reminder that ${c.name} is tomorrow at [time].\n\nJoin here: [link]\n\nSee you there.`,
      };
    case "Thanks for coming":
      return {
        subject: `Thank you for joining ${c.name}`,
        body: `Thank you for joining us. Here is the recording: [link]\n\nIf one part was useful to you, reply and tell me which. It shapes what we do next.`,
      };
    case "Download it today":
      return {
        subject: `${c.name} is out today`,
        body: `${c.name} is live on the App Store and Google Play.\n\n${c.product}\n\nDownload it here: [link]`,
      };
    case "Ask for a review":
      return {
        subject: `Could you leave ${c.name} a quick review?`,
        body: `Thank you for trying ${c.name}. If it has been useful, a short review helps more people find it: [link]\n\nAnd if something is not working, reply here and I will fix it.`,
      };
    case "Embargoed press note":
      return {
        subject: `Under embargo until ${c.day}: ${c.name}`,
        body: `I wanted to share news with you ahead of time. Please keep it under embargo until ${c.day} at [time].\n\n${c.product}\n\n[The announcement in two sentences]\n\nHappy to set up a short call or send the press kit: [link]`,
      };
    case "Thank you to supporters":
      return {
        subject: `Some news from ${c.name}`,
        body: `Before you read it anywhere else, I wanted to share our news with you: [the announcement].\n\nNone of this happens without customers and partners like you. Thank you.\n\nThe full story is here: [link]`,
      };
    default:
      return phase === "launch"
        ? { subject: `${c.name} is live`, body: `${c.name} is live today.\n\n${c.product}\n\nHere is the link: [link]` }
        : { subject: `${c.name}, ${c.day}`, body: `${c.product}\n\nIt goes out ${c.day}. Reply if you want to see it early.` };
  }
}

function eventCopy(launch: Launch, task: Task, c: Ctx): ActionPayload {
  const onLaunchDay = /war room|event invite|event day/i.test(task.title);
  const invite = /preview|briefing|invite/i.test(task.title);
  const title =
    task.title === "Launch day war room"
      ? `${c.name} launch day war room`
      : task.title === "Event invite"
        ? c.name
        : `${c.name}: ${task.title}`;
  return {
    kind: "event",
    title,
    description:
      task.title === "Launch day war room"
        ? `Watch signups, answer questions fast and share wins. Goal: ${c.goal}.`
        : task.title === "Event invite"
          ? `${c.product}\n\nJoin here: [link]`
          : `${task.title} for ${c.name}, before it goes out on ${c.day}.`,
    date: onLaunchDay ? launch.launchDate : addDays(task.dueDate, 1),
    time: task.title === "Launch day war room" ? "08:00" : "10:00",
    durationMinutes: task.title === "Launch day war room" ? 120 : task.title === "Event invite" ? 60 : 30,
    attendees: invite ? launch.contacts.map((x) => x.email) : [],
  };
}

function clipCopy(task: Task, c: Ctx, phase: Phase): ActionPayload {
  const base = { kind: "clip" as const, lengthSeconds: 20 };
  switch (task.title) {
    case "Behind the scenes clip":
      return {
        ...base,
        hook: "This is what launch week looks like from the inside.",
        shots: ["Desk at night, screens on", "Team reviewing the product together", "Close up of the product doing its job", "End card with the launch date"],
        caption: `Building ${c.name} for ${c.audience}. Launching ${c.day}.`,
      };
    case "The problem in 15 seconds":
      return {
        ...base,
        lengthSeconds: 15,
        hook: `If you are one of the ${c.audience}, you know this feeling.`,
        shots: ["The frustrating way it works today", "A sigh and a messy spreadsheet", "Text on screen with the launch date"],
        caption: `Something better lands ${c.day}.`,
      };
    case "Speaker teaser clip":
      return {
        ...base,
        hook: `One thing you will learn at ${c.name}.`,
        shots: ["Speaker to camera with the key idea", "Slide or demo snippet", "End card with the date and link"],
        caption: `Join us ${c.day}. Link in bio.`,
      };
    default:
      return {
        ...base,
        hook: phase === "launch" ? `${c.name} is live. Here it is in 20 seconds.` : `First look at ${c.name}.`,
        shots: ["Start on the problem", "Screen recording of the product solving it", "Founder to camera with one line on why", "End card with the link"],
        caption: phase === "launch" ? `${c.name} is out today. Built for ${c.audience}. Link in bio.` : `Coming ${c.day}.`,
      };
  }
}

function listingCopy(task: Task, c: Ctx): ActionPayload {
  switch (task.channel) {
    case "hacker_news":
      return {
        kind: "listing",
        title: `Show HN: ${c.name}, ${short(c.product, 56).toLowerCase()}`.slice(0, 80),
        tagline: "",
        body: `Hi HN, I built ${c.name}.\n\n${c.product}\n\nWhy: [the problem you hit yourself]\n\nHow it works: [one technical detail people will find interesting]\n\nTry it here: [link]. I would love blunt feedback.`,
        firstComment: `Maker here. Happy to answer anything about how ${c.name} works or what we got wrong along the way.`,
      };
    case "reddit":
      return {
        kind: "listing",
        title: `I built ${c.name} for ${c.audience}. Would love feedback`,
        tagline: "",
        body: `Hey everyone. ${c.product}\n\nI built it because [the problem]. It is live today and I am looking for honest feedback from people who deal with this.\n\n[link]`,
        firstComment: "",
      };
    default:
      return {
        kind: "listing",
        title: c.name.slice(0, 40),
        tagline: short(c.product, 60),
        body: c.product.slice(0, 500),
        firstComment: `Hey Product Hunt. I am the maker of ${c.name}.\n\nWe built it for ${c.audience} because [the problem].\n\nWhat it does today: [two or three things]\n\nI am here all day to answer questions. What would make it more useful for you?`,
      };
  }
}

function articleCopy(task: Task, c: Ctx, launch: Launch): ActionPayload {
  const funding = launch.type === "funding";
  return {
    kind: "article",
    title: funding ? `${c.name}: what comes next` : task.title === "Changelog article" ? `New in ${c.name}` : `Introducing ${c.name}`,
    body: funding
      ? `Today we are sharing news about ${c.name}.\n\n## Why now\n\n[The story]\n\n## What it is for\n\n[What the funding lets you do]\n\n## Thank you\n\nTo our team, customers and investors.\n\n[link]`
      : `${c.product}\n\n## The problem\n\n[What ${c.audience} deal with today]\n\n## What ${c.name} does\n\n[Two or three concrete things]\n\n## Try it\n\nIt is live today: [link]\n\nI would love your feedback in the comments.`,
    tags: ["launch", "startup"],
  };
}

function newsletterCopy(task: Task, c: Ctx, phase: Phase): ActionPayload {
  return {
    kind: "newsletter",
    subject: phase === "before" ? `Coming ${c.day}: ${c.name}` : `${c.name} is here`,
    previewText: short(c.product, 90),
    body:
      phase === "before"
        ? `${c.product}\n\nIt goes out on ${c.day}. Save your spot here: [link]\n\nSee you there,\n[Your name]`
        : `${c.name} is here.\n\n${c.product}\n\nWe built it for ${c.audience}. Here is how to start: [link]\n\nReply to this email with anything you think. I read every reply.\n\n[Your name]`,
  };
}
