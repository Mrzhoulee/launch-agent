export const INTEGRATION_IDS = [
  // Email
  "gmail",
  "resend",
  // Calendar
  "google_calendar",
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
  "facebook",
  // One connection for every social account
  "postiz",
  // Video
  "instagram",
  "tiktok",
  "youtube",
  // Launch sites
  "product_hunt",
  "hacker_news",
  "reddit",
  // Blog and newsletter
  "devto",
  "medium",
  "mailchimp",
  // Creative tools
  "canva",
  "capcut",
  // Prep and project tools
  "notion",
  "linear",
  // Automation
  "automation",
  // Results
  "stripe",
  "plausible",
] as const;

export type IntegrationId = (typeof INTEGRATION_IDS)[number];

export const ACTION_KINDS = ["post", "email", "event", "message", "clip", "listing", "article", "newsletter"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const LAUNCH_TYPES = ["product", "feature", "event", "app", "funding"] as const;
export type LaunchType = (typeof LAUNCH_TYPES)[number];

export type Trust = "ask" | "auto";

export type Contact = {
  name: string;
  email: string;
  company?: string;
  note?: string;
};

export type ChecklistItem = {
  id: string;
  label: string;
  done: boolean;
  doneAt?: number;
  doneBy?: string;
};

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

export type ClipPayload = {
  kind: "clip";
  hook: string;
  caption: string;
  shots: string[];
  lengthSeconds: number;
};

/** A launch site submission: Product Hunt, Hacker News or Reddit. */
export type ListingPayload = {
  kind: "listing";
  title: string;
  tagline: string;
  body: string;
  firstComment: string;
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

/** Creative work attached to an action, such as a Canva design. */
export type ActionAsset =
  | { type: "canva"; id: string; url: string; label: string }
  /** An image sent to Claude from Post images, sized for this channel. id is the media row. */
  | { type: "image"; id: string; url: string; label: string };

/** The sizes Post images sends to Claude, one per kind of feed. */
export const MEDIA_SIZES = ["social", "linkedin", "instagram"] as const;
export type MediaSize = (typeof MEDIA_SIZES)[number];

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
