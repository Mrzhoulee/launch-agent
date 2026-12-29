import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import type {
  ActionAsset,
  ActionKind,
  ActionPayload,
  ActionResult,
  ActionStatus,
  ChecklistItem,
  ClaudeFeature,
  Contact,
  EmailSearch,
  InboxMeta,
  InboxSource,
  InboxStatus,
  IntegrationId,
  LaunchScoreReport,
  LaunchStatus,
  LaunchType,
  StoredSize,
  PeopleSearch,
  SalesTarget,
  PlanPhase,
  PrepKit,
  ProductBrief,
  ProspectKind,
  ScanReport,
  ProspectResearch,
  SalesChannel,
  SalesStage,
  ResultReview,
  TaskStatus,
  TeardownResult,
  Trust,
  WatchPlatform,
  GoalSource,
} from "../types";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const bool = (name: string) => integer(name, { mode: "boolean" });

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull(),
  /** How far ahead the agent drafts, in hours. */
  lookaheadHours: integer("lookahead_hours").notNull().default(48),
  /** Local hours when nothing is sent. Null turns quiet hours off. */
  quietStart: integer("quiet_start").default(22),
  quietEnd: integer("quiet_end").default(7),
  /** Stops all drafting and sending. */
  paused: bool("paused").notNull().default(false),
  /** Fills [Your name] in drafts. */
  senderName: text("sender_name").notNull().default(""),
  voice: text("voice").notNull().default(""),
  bannedWords: text("banned_words", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  /** Team chat tool that gets a message when drafts need approval. */
  alertChannel: text("alert_channel").$type<IntegrationId>(),
  lastAlertAt: timestamp("last_alert_at"),
  /** Billing: the plan paid for, and the Stripe records behind it. */
  plan: text("plan").notNull().default("free"),
  planStatus: text("plan_status"),
  planRenewsAt: timestamp("plan_renews_at"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  /** Referrals: this workspace's invite code, and who invited it. */
  referralCode: text("referral_code").unique(),
  referredBy: text("referred_by"),
  /** Extra Claude actions from referrals. Spent after the monthly allowance and never reset. */
  bonusActions: integer("bonus_actions").notNull().default(0),
  /** All bonus actions ever given, so the cap holds however many are spent. */
  bonusEarned: integer("bonus_earned").notNull().default(0),
  /** When this workspace took one of the early founder spots. Null for everyone else. */
  earlyOfferAt: timestamp("early_offer_at"),
  /** Free months earned while on Free, given as a trial on the first paid plan. */
  freeMonthsPending: integer("free_months_pending").notNull().default(0),
  sharedOnXAt: timestamp("shared_on_x_at"),
  createdAt: timestamp("created_at").notNull(),
});

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  /** Stored lowercase. */
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at").notNull(),
});

export const memberships = sqliteTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    role: text("role").$type<"owner" | "member">().notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [uniqueIndex("memberships_user_workspace_idx").on(t.userId, t.workspaceId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    /** SHA-256 of the session token. The token itself only lives in the browser cookie. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** One row per open browser tab of a signed in person. Each tab checks in about once a minute. */
export const presence = sqliteTable(
  "presence",
  {
    /** userId:tabId, so a tab can only ever change its own person's row. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    title: text("title").notNull().default(""),
    /** True when the tab is in front, false when it is open in the background. */
    visible: bool("visible").notNull(),
    seenAt: timestamp("seen_at").notNull(),
  },
  (t) => [index("presence_seen_idx").on(t.seenAt)],
);

/** Each page a signed in person had open in a tab: when they got there and when that tab last checked in on it. */
export const pageVisits = sqliteTable(
  "page_visits",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** The presence row id (userId:tabId) of the tab. */
    tab: text("tab").notNull(),
    path: text("path").notNull(),
    title: text("title").notNull().default(""),
    startedAt: timestamp("started_at").notNull(),
    lastSeenAt: timestamp("last_seen_at").notNull(),
  },
  (t) => [index("page_visits_tab_idx").on(t.tab, t.lastSeenAt), index("page_visits_seen_idx").on(t.lastSeenAt)],
);

/** Each thing Ignita already told its owner about in Slack, so nothing is sent twice. The id is the event, like signup:usr_1. */
export const ownerAlerts = sqliteTable("owner_alerts", {
  id: text("id").primaryKey(),
  sentAt: timestamp("sent_at").notNull(),
});

/** Failed sign in attempts per email, to slow down password guessing. */
export const authAttempts = sqliteTable("auth_attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at").notNull(),
});

export const invites = sqliteTable(
  "invites",
  {
    /** SHA-256 of the invite token. */
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<"owner" | "member">().notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    usedBy: text("used_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("invites_workspace_idx").on(t.workspaceId)],
);

export const launches = sqliteTable(
  "launches",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").$type<LaunchType>().notNull().default("product"),
    product: text("product").notNull(),
    audience: text("audience").notNull(),
    goal: text("goal").notNull(),
    /** Number to reach, for the goal tracker. */
    goalTarget: integer("goal_target"),
    voice: text("voice").notNull().default(""),
    /** Where people should go. Fills [link] with a tracked link. */
    link: text("link").notNull().default(""),
    /** Local date in the workspace timezone, YYYY-MM-DD. */
    launchDate: text("launch_date").notNull(),
    channels: text("channels", { mode: "json" }).$type<IntegrationId[]>().notNull(),
    contacts: text("contacts", { mode: "json" }).$type<Contact[]>().notNull(),
    checklist: text("checklist", { mode: "json" }).$type<ChecklistItem[]>().notNull().default(sql`'[]'`),
    /** Positioning, messages, FAQ, outreach targets and assets to prepare. */
    prepKit: text("prep_kit", { mode: "json" }).$type<PrepKit>(),
    /** What Claude learned from the product page at the launch link. */
    productBrief: text("product_brief", { mode: "json" }).$type<ProductBrief>(),
    /** Claude's summary of the plan: what happens in each stretch of time. */
    planSummary: text("plan_summary", { mode: "json" }).$type<PlanPhase[]>(),
    /** Searches that find people to start sales conversations with. */
    salesSearches: text("sales_searches", { mode: "json" }).$type<PeopleSearch[]>(),
    /** Who a real user is, in the founder's words, and the people they marked as wrong. */
    salesTarget: text("sales_target", { mode: "json" }).$type<SalesTarget>(),
    /** The founder's own first message for Sales, with [first name] and [about them] spots. Kept word for word. */
    salesPitch: text("sales_pitch"),
    status: text("status").$type<LaunchStatus>().notNull().default("active"),
    plannedBy: text("planned_by").$type<"claude" | "template">(),
    /** Secret for the calendar feed URL. */
    feedToken: text("feed_token"),
    /** Set while the public recap page is on. The page lives at /recap/<token>. */
    recapToken: text("recap_token").unique(),
    /** Set while the plan is public. The page lives at /plan/<token>. Null means private, which is the default. */
    shareToken: text("share_token").unique(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("launches_workspace_idx").on(t.workspaceId)],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    offsetDays: integer("offset_days").notNull(),
    /** Local date, YYYY-MM-DD. */
    dueDate: text("due_date").notNull(),
    /** Local time, HH:mm. */
    dueTime: text("due_time").notNull(),
    channel: text("channel").$type<IntegrationId>().notNull(),
    kind: text("kind").$type<ActionKind>().notNull(),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    status: text("status").$type<TaskStatus>().notNull().default("planned"),
    /** Set when a person added the task by hand. */
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("tasks_launch_idx").on(t.launchId)],
);

export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    trigger: text("trigger").$type<"schedule" | "manual">().notNull(),
    startedAt: timestamp("started_at").notNull(),
    finishedAt: timestamp("finished_at"),
    summary: text("summary"),
    stats: text("stats", { mode: "json" }).$type<RunStats>(),
  },
  (t) => [index("runs_workspace_idx").on(t.workspaceId)],
);

export type RunStats = {
  launches: number;
  drafted: number;
  waiting: number;
  autoApproved: number;
  sent: number;
  failed: number;
  held?: number;
};

export const actions = sqliteTable(
  "actions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    /** Set when the item sends a Sales email: it goes out through Sales, and leaves with the person. */
    prospectId: text("prospect_id").references((): AnySQLiteColumn => prospects.id, { onDelete: "cascade" }),
    integrationId: text("integration_id").$type<IntegrationId>().notNull(),
    kind: text("kind").$type<ActionKind>().notNull(),
    payload: text("payload", { mode: "json" }).$type<ActionPayload>().notNull(),
    status: text("status").$type<ActionStatus>().notNull(),
    scheduledFor: timestamp("scheduled_for").notNull(),
    result: text("result", { mode: "json" }).$type<ActionResult>(),
    error: text("error"),
    /** User who approved or skipped it. */
    decidedBy: text("decided_by"),
    /** True when a person changed the draft before approving. */
    edited: bool("edited").notNull().default(false),
    assets: text("assets", { mode: "json" }).$type<ActionAsset[]>().notNull().default(sql`'[]'`),
    createdAt: timestamp("created_at").notNull(),
    decidedAt: timestamp("decided_at"),
    executedAt: timestamp("executed_at"),
  },
  (t) => [
    index("actions_workspace_status_idx").on(t.workspaceId, t.status),
    index("actions_launch_idx").on(t.launchId),
  ],
);

export const connections = sqliteTable(
  "connections",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    integrationId: text("integration_id").$type<IntegrationId>().notNull(),
    trust: text("trust").$type<Trust>().notNull().default("ask"),
    /** Encrypted JSON. Never sent to the browser. */
    secrets: text("secrets"),
    /** Human readable account name, for example the Google account email. */
    label: text("label"),
    connectedAt: timestamp("connected_at"),
  },
  (t) => [uniqueIndex("connections_workspace_integration_idx").on(t.workspaceId, t.integrationId)],
);

/** Which Ignita person a Slack person is, so Slack knows who may approve. One Slack person can be on several teams. */
export const slackPeople = sqliteTable(
  "slack_people",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** Slack workspace and member, like T1:U1. */
    slackId: text("slack_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.slackId] })],
);

export const activity = sqliteTable(
  "activity",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id").references(() => launches.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    /** The person who did it. Empty when the agent did it. */
    userId: text("user_id"),
    level: text("level").$type<"info" | "success" | "warning" | "error">().notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("activity_workspace_idx").on(t.workspaceId, t.createdAt), index("activity_created_idx").on(t.createdAt)],
);

export const contacts = sqliteTable(
  "contacts",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Stored lowercase. */
    email: text("email").notNull(),
    company: text("company").notNull().default(""),
    note: text("note").notNull().default(""),
    groups: text("groups", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    /** Never email this person. */
    doNotContact: bool("do_not_contact").notNull().default(false),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [uniqueIndex("contacts_workspace_email_idx").on(t.workspaceId, t.email)],
);

/** Short links that count clicks and add UTM tags, one per drafted item. */
export const links = sqliteTable(
  "links",
  {
    code: text("code").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    actionId: text("action_id"),
    channel: text("channel").$type<IntegrationId>().notNull(),
    url: text("url").notNull(),
    clicks: integer("clicks").notNull().default(0),
    lastClickedAt: timestamp("last_clicked_at"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("links_launch_idx").on(t.launchId)],
);

/** Progress toward a launch goal, logged by hand or synced from a connected tool. */
export const goalEntries = sqliteTable(
  "goal_entries",
  {
    id: text("id").primaryKey(),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    /** Local date, YYYY-MM-DD. */
    date: text("date").notNull(),
    value: integer("value").notNull(),
    source: text("source").$type<"manual" | GoalSource>().notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("goal_entries_launch_idx").on(t.launchId, t.date)],
);

/** The conversation with Claude, the launch manager. */
export const claudeMessages = sqliteTable(
  "claude_messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    role: text("role").$type<"user" | "assistant">().notNull(),
    content: text("content").notNull(),
    /** Plain list of changes Claude made in this turn. */
    changes: text("changes", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("claude_messages_workspace_idx").on(t.workspaceId, t.createdAt), index("claude_messages_created_idx").on(t.createdAt)],
);

/** Claude actions used per workspace per calendar month (UTC), for plan limits. */
export const usage = sqliteTable(
  "usage",
  {
    /** workspaceId:YYYY-MM */
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    claudeActions: integer("claude_actions").notNull().default(0),
    /** Actions paid for with bonus actions after the monthly allowance ran out. */
    bonusUsed: integer("bonus_used").notNull().default(0),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [index("usage_workspace_idx").on(t.workspaceId, t.month)],
);

/**
 * One row for every call to Claude, which is one Claude action: who asked, what it was for, and what it cost.
 * The admin page reads this. What people wrote is never saved here.
 */
export const claudeCalls = sqliteTable(
  "claude_calls",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** The signed in person who asked. Empty when Ignita did it on its own, like the scheduled runs. */
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    feature: text("feature").$type<ClaudeFeature>().notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    webSearches: integer("web_searches").notNull().default(0),
    /** Millionths of a dollar at Anthropic's list prices. Empty when the model has no known price. */
    costMicros: integer("cost_micros"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("claude_calls_created_idx").on(t.createdAt), index("claude_calls_workspace_idx").on(t.workspaceId, t.createdAt)],
);

/** Competitor teardowns: Claude reads a rival's launch and says what to borrow. */
export const teardowns = sqliteTable(
  "teardowns",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    title: text("title").notNull().default(""),
    result: text("result", { mode: "json" }).$type<TeardownResult>().notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("teardowns_launch_idx").on(t.launchId, t.createdAt)],
);

/** Links the war room keeps an eye on during a launch, like the Hacker News thread. */
export const watchedThreads = sqliteTable(
  "watched_threads",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    platform: text("platform").$type<WatchPlatform>().notNull(),
    url: text("url").notNull(),
    /** The post id on that platform, when Ignita can read its comments. */
    externalId: text("external_id"),
    /** The team's own username there, so their comments are not treated as questions. */
    selfHandle: text("self_handle").notNull().default(""),
    lastCheckedAt: timestamp("last_checked_at"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("watched_threads_launch_idx").on(t.launchId)],
);

/** One row per workspace that signed up with someone's invite link. */
export const referrals = sqliteTable(
  "referrals",
  {
    id: text("id").primaryKey(),
    referrerWorkspaceId: text("referrer_workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    referredWorkspaceId: text("referred_workspace_id")
      .notNull()
      .unique()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at").notNull(),
    /** First launch created by the friend. The referrer gets bonus actions then. */
    launchedAt: timestamp("launched_at"),
    /** First payment by the friend. The referrer gets a free month then. */
    paidAt: timestamp("paid_at"),
    /** How the free month was given: credit on Stripe, saved for a first paid month, or not given past the cap. */
    reward: text("reward").$type<"credit" | "pending" | "capped">(),
  },
  (t) => [index("referrals_referrer_idx").on(t.referrerWorkspaceId)],
);

/** Images sent to Claude from Post images. One send makes a group with one row per size. */
export const media = sqliteTable(
  "media",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    groupId: text("group_id").notNull(),
    size: text("size").$type<StoredSize>().notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    mime: text("mime").notNull(),
    /** Base64 image bytes. */
    data: text("data").notNull(),
    /** What Claude sees in the image, used when it writes the posts. */
    description: text("description").notNull().default(""),
    /** Set once the file is uploaded to Postiz, so it is uploaded only once. */
    postizId: text("postiz_id"),
    postizPath: text("postiz_path"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("media_launch_idx").on(t.launchId, t.createdAt), index("media_group_idx").on(t.groupId)],
);

/** Customer messages, replies and comments that Claude answers. */
export const inboxMessages = sqliteTable(
  "inbox_messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id").references(() => launches.id, { onDelete: "set null" }),
    source: text("source").$type<InboxSource>().notNull(),
    externalId: text("external_id").notNull(),
    fromName: text("from_name").notNull().default(""),
    fromAddress: text("from_address").notNull().default(""),
    subject: text("subject").notNull().default(""),
    body: text("body").notNull(),
    receivedAt: timestamp("received_at").notNull(),
    status: text("status").$type<InboxStatus>().notNull().default("new"),
    reply: text("reply").notNull().default(""),
    /** Claude's note on why it skipped a message or left it for a person. */
    reason: text("reason").notNull().default(""),
    meta: text("meta", { mode: "json" }).$type<InboxMeta>().notNull(),
    repliedAt: timestamp("replied_at"),
    repliedBy: text("replied_by"),
    error: text("error"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("inbox_messages_source_idx").on(t.workspaceId, t.source, t.externalId),
    index("inbox_messages_status_idx").on(t.workspaceId, t.status, t.receivedAt),
  ],
);

/** Per workspace and source: where reading left off, and whether Claude replies on its own. */
export const inboxSources = sqliteTable(
  "inbox_sources",
  {
    /** workspaceId:source */
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    source: text("source").$type<InboxSource>().notNull(),
    cursor: text("cursor"),
    autoReply: bool("auto_reply").notNull().default(false),
    lastCheckedAt: timestamp("last_checked_at"),
    lastError: text("last_error"),
  },
  (t) => [index("inbox_sources_workspace_idx").on(t.workspaceId)],
);

/** People a founder wants to start a sales conversation with, and where each conversation stands. */
export const prospects = sqliteTable(
  "prospects",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** The product they are being told about. */
    launchId: text("launch_id").references(() => launches.id, { onDelete: "set null" }),
    name: text("name").notNull().default(""),
    /** Stored lowercase. Empty when the founder only has a profile link. */
    email: text("email").notNull().default(""),
    link: text("link").notNull().default(""),
    channel: text("channel").$type<SalesChannel>().notNull().default("email"),
    kind: text("kind").$type<ProspectKind>().notNull().default("buyer"),
    /** A creator's followers or subscribers. Null when nobody could confirm it. */
    followers: integer("followers"),
    /** What the founder knows or pasted about them. */
    notes: text("notes").notNull().default(""),
    research: text("research", { mode: "json" }).$type<ProspectResearch>().notNull(),
    /** Written from the founder's own pitch: Claude only filled in the line about them. */
    fromPitch: bool("from_pitch").notNull().default(false),
    subject: text("subject").notNull().default(""),
    message: text("message").notNull().default(""),
    followUps: text("follow_ups", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    stage: text("stage").$type<SalesStage>().notNull().default("draft"),
    sentAt: timestamp("sent_at"),
    /** Last time anything went to them, for the daily email cap. */
    lastSentAt: timestamp("last_sent_at"),
    followUpsSent: integer("follow_ups_sent").notNull().default(0),
    /** When the next follow up is due. Null once they reply or the follow ups are done. */
    nextFollowUpAt: timestamp("next_follow_up_at"),
    /** Set when the first message went out through Gmail, so follow ups stay in the same thread. */
    gmailThreadId: text("gmail_thread_id"),
    gmailMessageId: text("gmail_message_id"),
    repliedAt: timestamp("replied_at"),
    /** Where the search for their email stands. Empty until someone asks for it. */
    emailSearch: text("email_search").$type<EmailSearch>(),
    emailSearchAt: timestamp("email_search_at"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [index("prospects_workspace_stage_idx").on(t.workspaceId, t.stage), index("prospects_follow_up_idx").on(t.workspaceId, t.nextFollowUpAt)],
);

/** Results reviews: Claude compares the messages that got replies with the ones that did not. */
export const resultReviews = sqliteTable(
  "result_reviews",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    result: text("result", { mode: "json" }).$type<ResultReview>().notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("result_reviews_workspace_idx").on(t.workspaceId, t.createdAt)],
);

/** Product scans: the free report anyone can run from the homepage, and the one in launch setup. */
export const productScans = sqliteTable(
  "product_scans",
  {
    id: text("id").primaryKey(),
    /** The page as typed, made comparable: lower case host, no trailing slash, no hash. Used to reuse a fresh report. */
    urlKey: text("url_key").notNull(),
    /** A salted hash of the visitor's IP address, for the daily limit. Never the address itself. */
    ipHash: text("ip_hash"),
    /** Set when someone signed in ran it. */
    workspaceId: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    report: text("report", { mode: "json" }).$type<ScanReport>().notNull(),
    model: text("model").notNull().default(""),
    /** Millionths of a dollar at Anthropic's list prices. */
    costMicros: integer("cost_micros"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("product_scans_url_idx").on(t.urlKey, t.createdAt), index("product_scans_ip_idx").on(t.ipHash, t.createdAt), index("product_scans_created_idx").on(t.createdAt)],
);

/** How likely a launch is to reach its goal, scored by Claude before it starts. Every score is kept, so the founder sees it move. */
export const launchScores = sqliteTable(
  "launch_scores",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    report: text("report", { mode: "json" }).$type<LaunchScoreReport>().notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("launch_scores_launch_idx").on(t.launchId, t.createdAt), index("launch_scores_workspace_idx").on(t.workspaceId)],
);

export type Workspace = typeof workspaces.$inferSelect;
export type User = typeof users.$inferSelect;
export type Launch = typeof launches.$inferSelect;
export type LaunchScore = typeof launchScores.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Action = typeof actions.$inferSelect;
export type Connection = typeof connections.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type ActivityEntry = typeof activity.$inferSelect;
export type ContactRow = typeof contacts.$inferSelect;
export type LinkRow = typeof links.$inferSelect;
export type GoalEntry = typeof goalEntries.$inferSelect;
export type ClaudeMessage = typeof claudeMessages.$inferSelect;
export type MediaRow = typeof media.$inferSelect;
export type InboxMessage = typeof inboxMessages.$inferSelect;
export type InboxSourceRow = typeof inboxSources.$inferSelect;
export type Referral = typeof referrals.$inferSelect;
export type Teardown = typeof teardowns.$inferSelect;
export type WatchedThread = typeof watchedThreads.$inferSelect;
export type PresenceRow = typeof presence.$inferSelect;
export type ProspectRow = typeof prospects.$inferSelect;
export type ClaudeCall = typeof claudeCalls.$inferSelect;
export type ProductScan = typeof productScans.$inferSelect;
export type ResultReviewRow = typeof resultReviews.$inferSelect;
