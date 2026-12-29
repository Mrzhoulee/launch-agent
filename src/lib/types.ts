export const INTEGRATION_IDS = [
  // Email
  "gmail",
  "outlook",
  "resend",
  // Calendar
  "google_calendar",
  // Customer chat
  "messenger",
  // Team chat and community
  "slack",
  "teams",
  "discord",
  "telegram",
  // Social
  "x",
  "linkedin",
  "threads",
  "bluesky",
  "mastodon",
  "facebook",
  "pinterest",
  // One connection for every social account
  "postiz",
  "buffer",
  // Video
  "instagram",
  "tiktok",
  "youtube",
  // Launch sites
  "product_hunt",
  "hacker_news",
  "reddit",
  // Blog and newsletter
  "wordpress",
  "devto",
  "medium",
  "mailchimp",
  // Creative tools
  "canva",
  "capcut",
  // Prep and project tools
  "notion",
  "linear",
  "trello",
  "asana",
  "clickup",
  // Where the people from Sales go
  "hubspot",
  "airtable",
  "google_sheets",
  // Automation
  "automation",
  // Results
  "stripe",
  "google_analytics",
  "plausible",
  "calendly",
] as const;

export type IntegrationId = (typeof INTEGRATION_IDS)[number];

export const ACTION_KINDS = ["post", "email", "event", "message", "clip", "listing", "article", "newsletter"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const LAUNCH_TYPES = ["product", "relaunch", "growth", "feature", "event", "app", "funding"] as const;
export type LaunchType = (typeof LAUNCH_TYPES)[number];

export type Trust = "ask" | "auto";

export type Contact = {
  name: string;
  email: string;
  company?: string;
  note?: string;
};

/** Parts of the business a prep to-do belongs to. */
export const PREP_AREAS = ["product", "tech", "finance", "team", "legal", "support", "marketing"] as const;
export type PrepArea = (typeof PREP_AREAS)[number];

/** A prep to-do: something the team must do before launch that is not a post or an email. */
export type ChecklistItem = {
  id: string;
  label: string;
  done: boolean;
  doneAt?: number;
  doneBy?: string;
  area?: PrepArea;
  /** Local date it should be done by, YYYY-MM-DD. */
  due?: string;
  /** Why it matters for this launch. */
  why?: string;
  /** Claude's steps for doing it, written when someone asks. */
  how?: string;
  /** Made by the plan, so a new plan can replace it while it is not done. */
  planned?: boolean;
};

/** One stretch of the plan in plain words, for the summary at the top of a launch. */
export type PlanPhase = { fromOffset: number; toOffset: number; title: string; summary: string };

export type PostPayload = { kind: "post"; text: string };

export type EmailPayload = {
  kind: "email";
  to: string;
  toName: string;
  subject: string;
  body: string;
};

export type EventPayload = {
  kind: "event";
  title: string;
  description: string;
  /** Local date in the workspace timezone, YYYY-MM-DD. */
  date: string;
  /** Local time in the workspace timezone, HH:mm. */
  time: string;
  durationMinutes: number;
  attendees: string[];
};

export type MessagePayload = { kind: "message"; text: string };

/** Who can see a TikTok video, in TikTok's own terms. */
export const TIKTOK_PRIVACY = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"] as const;
export type TikTokPrivacy = (typeof TIKTOK_PRIVACY)[number];

/** What the person picks for each TikTok video. Everything starts off, because TikTok wants every choice made by hand. */
export type TikTokSettings = {
  privacy?: TikTokPrivacy;
  comment?: boolean;
  duet?: boolean;
  stitch?: boolean;
  /** The video promotes something. Then at least one of the next two is on. */
  promotes?: boolean;
  yourBrand?: boolean;
  brandedContent?: boolean;
};

export const YOUTUBE_PRIVACY = ["public", "unlisted", "private"] as const;
export type YouTubePrivacy = (typeof YOUTUBE_PRIVACY)[number];

export type YouTubeSettings = {
  /** The video's title. The hook is used when it is empty. */
  title?: string;
  privacy?: YouTubePrivacy;
  madeForKids?: boolean;
};

export type ClipPayload = {
  kind: "clip";
  hook: string;
  caption: string;
  shots: string[];
  lengthSeconds: number;
  /** A direct https link to the finished video file, for posting to TikTok, YouTube and Instagram. */
  videoUrl?: string;
  tiktok?: TikTokSettings;
  youtube?: YouTubeSettings;
};

/** A launch site submission: Product Hunt, Hacker News or Reddit. */
export type ListingPayload = {
  kind: "listing";
  title: string;
  tagline: string;
  body: string;
  firstComment: string;
  /** Reddit only: the community Claude suggests, without r/. A person checks its rules and can change it. */
  subreddit?: string;
};

export type ArticlePayload = { kind: "article"; title: string; body: string; tags: string[] };

export type NewsletterPayload = { kind: "newsletter"; subject: string; previewText: string; body: string };

export type ActionPayload =
  | PostPayload
  | EmailPayload
  | EventPayload
  | MessagePayload
  | ClipPayload
  | ListingPayload
  | ArticlePayload
  | NewsletterPayload;

export type ActionResult = {
  /** True when demo mode stood in for a tool that is not connected. */
  simulated?: boolean;
  /** Link to the thing that was created (sent email, calendar event, draft). */
  url?: string;
  /** For tools without a posting API: a link that opens the composer with the draft filled in. */
  handoffUrl?: string;
  externalId?: string;
  note?: string;
};

/** The words on a design. Written with the draft, so the picture and the text say one thing. */
export type DesignCopy = {
  headline: string;
  sub: string;
  /** Clips: the words on screen for each shot. Product Hunt: one per gallery image. Other posts: up to three short points. */
  points: string[];
};

/** Creative work attached to an action, such as a Canva design. */
export type ActionAsset =
  /** What the design says, before it is made. job is a Canva import still running, error is why it could not be made. */
  | { type: "design"; copy: DesignCopy; job?: string; error?: string }
  | { type: "canva"; id: string; url: string; label: string }
  /** An image that goes out with the post, sized for this channel. id is the media row. from is set when it is the Canva design. */
  | { type: "image"; id: string; url: string; label: string; from?: "canva" };

/** The sizes Post images sends to Claude, one per kind of feed. */
export const MEDIA_SIZES = ["social", "linkedin", "instagram"] as const;
export type MediaSize = (typeof MEDIA_SIZES)[number];
/** What a stored image is: one of the sizes above, or a finished Canva design that belongs to one post. */
export type StoredSize = MediaSize | "design";

export type ActionStatus = "pending" | "approved" | "executing" | "executed" | "rejected" | "failed";

export type TaskStatus = "planned" | "drafted" | "skipped";

export type LaunchStatus = "active" | "paused" | "done";

/** Launch prep kit: the groundwork written before anything goes out. */
export type PrepKit = {
  by: "claude" | "template";
  generatedAt: string;
  positioning: { oneLiner: string; tagline: string; shortDescription: string; longDescription: string };
  messages: string[];
  faq: { q: string; a: string }[];
  outreach: { who: string; why: string; where: string; ask: string }[];
  assets: { id: string; item: string; spec: string; done: boolean }[];
};

/** What Claude learned from the launch's product page. */
export type ProductBrief = {
  by: "claude" | "page";
  url: string;
  readAt: string;
  pageTitle: string;
  summary: string;
  whatItDoes: string;
  whoItsFor: string;
  features: string[];
  pricing: string;
  callToAction: string;
  /** Things the page leaves unclear, or where it disagrees with the launch description. */
  gaps: string[];
  /** Set when the page had almost no readable text. */
  thin?: boolean;
};

/** Where an inbox message came from. "manual" is one pasted in by a person. */
/** Tools the goal tracker can read a number from. */
export const GOAL_SOURCES = ["stripe", "google_analytics", "plausible", "calendly"] as const satisfies readonly IntegrationId[];
export type GoalSource = (typeof GOAL_SOURCES)[number];

export const INBOX_SOURCES = ["gmail", "outlook", "messenger", "bluesky", "telegram", "manual"] as const;
export type InboxSource = (typeof INBOX_SOURCES)[number];

/**
 * new: not read by Claude yet. drafted: Claude wrote a reply for you to approve.
 * needs_you: Claude left it for a person. replied, skipped, failed: done.
 */
export type InboxStatus = "new" | "drafted" | "needs_you" | "replied" | "skipped" | "failed";

/** What it takes to answer a message in the place it came from. */
export type InboxMeta =
  | { kind: "gmail"; threadId: string; messageId: string; references: string; subject: string }
  | { kind: "outlook"; messageId: string }
  | { kind: "messenger"; conversationId: string; personId: string; pageId: string }
  | { kind: "bluesky"; uri: string; cid: string; rootUri: string; rootCid: string }
  | { kind: "telegram"; chatId: number; messageId: number }
  | { kind: "manual"; platform: string; url?: string };

/** A task idea from a competitor teardown, ready to add to the plan. */
export type TeardownIdea = {
  title: string;
  channel: IntegrationId;
  kind: ActionKind;
  /** Days from launch day: -3 is three days before. */
  day: number;
  time: string;
  brief: string;
  /** Set once it was added to the plan. */
  addedTaskId?: string;
};

export type TeardownResult = {
  summary: string;
  worked: string[];
  borrow: string[];
  gaps: string[];
  ideas: TeardownIdea[];
};

/** The checks a product scan scores. Each is 0 to 10, and the overall score is their average times ten. */
export const SCAN_CHECKS = ["pitch", "audience", "proof", "pricing", "action", "reach"] as const;
export type ScanCheckId = (typeof SCAN_CHECKS)[number];

export type ScanCheck = {
  id: ScanCheckId;
  score: number;
  /** What the page shows for this check, in a sentence. */
  found: string;
  /** The honest feedback, in a sentence or two. */
  feedback: string;
  /** The one change that would raise the score. */
  fix: string;
};

/** A short, honest report on how ready a product is to win users, scored on checks the page shows. */
export type ScanReport = {
  url: string;
  pageTitle: string;
  productName: string;
  /** One honest sentence: the verdict. */
  verdict: string;
  /** 0 to 100, the average of the checks times ten. */
  score: number;
  checks: ScanCheck[];
  /** The one thing most likely to stop it getting users. */
  biggestRisk: string;
  /** The page had almost no readable text, so the scan saw little. */
  thin?: boolean;
};

/** What decides if a launch reaches its goal, scored before it starts. */
export const LAUNCH_CHECKS = ["need", "audience", "offer", "proof", "reach", "channels", "goal", "ready"] as const;
export type LaunchCheckId = (typeof LAUNCH_CHECKS)[number];

/** One check on a launch: a score out of 10, why it got it, and one change that would raise it. */
export type LaunchCheck = { id: LaunchCheckId; score: number; why: string; fix: string };

/** How likely a launch is to reach its goal, in Claude's opinion. */
export type LaunchScoreReport = {
  /** 0 to 100, the average of the checks times ten. */
  score: number;
  verdict: string;
  /** The one thing most likely to stop it. */
  biggestRisk: string;
  checks: LaunchCheck[];
  /** The counted facts Claude was given, so the founder can see what it knew. */
  facts: string[];
  /** What the founder said they already have. */
  notes: string;
};

export const WATCH_PLATFORMS = ["hacker_news", "product_hunt", "reddit", "x", "other"] as const;
export type WatchPlatform = (typeof WATCH_PLATFORMS)[number];

// Sales: cold outreach that starts conversations

export const SALES_CHANNELS = ["email", "x", "linkedin", "other"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

/** Why someone is in Sales: a possible customer, or a creator to pay for a post. */
export const PROSPECT_KINDS = ["buyer", "creator"] as const;
export type ProspectKind = (typeof PROSPECT_KINDS)[number];

/** draft: written, not sent. sent: waiting on a reply, follow ups run. Then replied, call, won or lost. */
export const SALES_STAGES = ["draft", "sent", "replied", "call", "won", "lost"] as const;
export type SalesStage = (typeof SALES_STAGES)[number];

/** Where the search for a Sales person's email stands. skip: a private person who posted, so Ignita does not look for one. */
export type EmailSearch = "queued" | "working" | "found" | "none" | "skip";

/** What Claude learned about the person before writing to them. */
export type ProspectResearch = {
  fit: "strong" | "some" | "weak";
  fitReason: string;
  /** The one true, specific detail about them the opener uses. Empty when there was none. */
  hook: string;
  whyNow: string;
  /** Where the facts came from: their page, the founder's notes, or both. */
  source: string;
};

export const SEARCH_SPOTS = [
  "x",
  "linkedin",
  "facebook",
  "facebook_groups",
  "reddit",
  "threads",
  "tiktok",
  "youtube",
  "instagram",
  "bluesky",
  "hn",
  "google",
  "shopee",
  "lazada",
] as const;
export type SearchSpot = (typeof SEARCH_SPOTS)[number];

/** A ready search that finds people who have the problem right now. */
export type PeopleSearch = { where: SearchSpot; title: string; why: string; query: string; url: string };

/** Who Find people looks for. auto: Claude decides from the product. */
export const LOOKING_FOR = ["auto", "people", "businesses", "both"] as const;
export type LookingFor = (typeof LOOKING_FOR)[number];

/** Why someone Ignita found was not a real user. */
export const WRONG_REASONS = ["business", "not_a_person", "no_need", "seller", "other"] as const;
export type WrongReason = (typeof WRONG_REASONS)[number];

/** What the founder told Ignita about real users of one product, so every search gets closer. */
export type SalesTarget = {
  looking: LookingFor;
  /** A real user in the founder's own words. Empty when they wrote nothing. */
  who: string;
  /** People the founder marked as wrong, newest first. */
  wrong: { link: string; about: string; reason: WrongReason }[];
};

/** What Claude saw when it read the messages that got replies next to the ones that did not. */
export type ResultReview = {
  summary: string;
  /** What the answered messages have in common. Empty when nothing stands out. */
  answered: string[];
  /** What the unanswered ones have in common. */
  ignored: string[];
  /** What to change in the next messages. */
  changes: string[];
  /** How many messages of each Claude read, and the counts at that time. */
  read: { answered: number; ignored: number };
  written: number;
  replied: number;
};

/** What Ignita uses Claude for. Every call to Claude names one, so the admin page can show what the actions and credits went on. */
export const CLAUDE_FEATURES = {
  setup: "Reading product pages",
  plan: "Planning launches",
  drafts: "Writing drafts",
  rewrite: "Rewriting and polishing",
  prep: "Launch prep",
  teardown: "Studying competitors",
  scan: "Product scan reports",
  launch_score: "Launch success scores",
  inbox: "Answering customers",
  find_people: "Finding people",
  find_creators: "Finding creators",
  find_emails: "Finding emails",
  sales: "Writing sales messages",
  results: "Results reviews",
  images: "Looking at images",
  chat: "Ask Claude chat",
} as const;
export type ClaudeFeature = keyof typeof CLAUDE_FEATURES;
