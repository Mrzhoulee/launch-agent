import type { ActionKind, ActionPayload, IntegrationId } from "../types";

/**
 * Every tool Ignita works with, and what it does with each one.
 * This file has no server code so the UI can import it.
 */

export type Category =
  | "Email"
  | "Calendar"
  | "Customer chat"
  | "Team chat"
  | "Community"
  | "Social"
  | "Video"
  | "Launch sites"
  | "Blog"
  | "Newsletter"
  | "Creative"
  | "Planning"
  | "Sales"
  | "Automation"
  | "Results";

/**
 * channel: Claude plans and drafts work for it.
 * creative: makes designs and edits for drafts.
 * prep: receives the launch checklist and plan.
 * automation: receives every approved item.
 * publisher: publishes posts for many social channels through one connection.
 * metrics: feeds the goal tracker.
 * inbox: Claude reads and answers the messages people send there.
 * people: receives the people from Sales.
 */
export type Role = "channel" | "creative" | "prep" | "automation" | "metrics" | "publisher" | "inbox" | "people";

export type Field = {
  name: string;
  label: string;
  placeholder?: string;
  hint?: string;
  secret?: boolean;
  optional?: boolean;
  /** For URL fields: allowed hosts. A leading dot allows subdomains. */
  hosts?: string[];
  /** Pages where you get this key or link. Shown under the field. */
  links?: { text: string; href: string }[];
};

export type GoogleScope = "gmail" | "calendar" | "sheets" | "analytics";

export type ConnectMethod =
  | { type: "google"; scope: GoogleScope }
  | { type: "canva" }
  /** Only by signing in on the tool's website. Hidden until the server has the app keys for it. */
  | { type: "signin"; note: string }
  | { type: "fields"; fields: Field[] }
  /** note is true with nothing set up. signIn is what changes once the person signs in on the tool's website. */
  | { type: "handoff"; note: string; signIn?: string };

export type IntegrationMeta = {
  id: IntegrationId;
  name: string;
  category: Category;
  role: Role;
  /** One line on what Claude does with this tool. */
  does: string;
  kinds: ActionKind[];
  connect: ConnectMethod;
  /** Character limit for the main text, when the platform has one. */
  limit?: number;
  listingLimits?: { title?: number; tagline?: number };
  /** Audience for drafting tone: internal team or the public. */
  audience?: "team" | "public" | "people";
};

const SLACK_HOSTS = ["hooks.slack.com"];
const DISCORD_HOSTS = ["discord.com", "discordapp.com"];
const TEAMS_HOSTS = [".logic.azure.com", ".powerplatform.com", ".webhook.office.com", ".azure-api.net"];
const AUTOMATION_HOSTS = ["hooks.zapier.com", ".make.com", ".integromat.com", ".app.n8n.cloud", ".n8n.cloud", ".pipedream.net"];

export const CATALOG: Record<IntegrationId, IntegrationMeta> = {
  gmail: {
    id: "gmail",
    name: "Gmail",
    category: "Email",
    role: "channel",
    does: "Sends personal outreach to each contact from your inbox, and reads replies and questions so Claude can answer them.",
    kinds: ["email"],
    connect: { type: "google", scope: "gmail" },
    audience: "people",
  },
  outlook: {
    id: "outlook",
    name: "Outlook",
    category: "Email",
    role: "channel",
    does: "Sends personal outreach from your Outlook or Microsoft 365 inbox, and reads replies and questions so Claude can answer them.",
    kinds: ["email"],
    connect: { type: "signin", note: "Works with Outlook.com, Hotmail and Microsoft 365 work accounts." },
    audience: "people",
  },
  resend: {
    id: "resend",
    name: "Resend",
    category: "Email",
    role: "channel",
    does: "Sends launch emails from your own domain.",
    kinds: ["email"],
    connect: {
      type: "fields",
      fields: [
        { name: "apiKey", label: "API key", placeholder: "re_...", secret: true, links: [{ text: "Get it in Resend", href: "https://resend.com/api-keys" }] },
        { name: "from", label: "From address", placeholder: "Otto <otto@yourdomain.com>", hint: "Must be on a domain you verified in Resend.", links: [{ text: "Verify your domain in Resend", href: "https://resend.com/domains" }] },
      ],
    },
    audience: "people",
  },
  google_calendar: {
    id: "google_calendar",
    name: "Google Calendar",
    category: "Calendar",
    role: "channel",
    does: "Books launch milestones, war rooms, demos and partner calls.",
    kinds: ["event"],
    connect: { type: "google", scope: "calendar" },
  },
  messenger: {
    id: "messenger",
    name: "Messenger",
    category: "Customer chat",
    role: "inbox",
    does: "Reads the messages people send your Facebook Page and writes an answer to each one. You approve it, or let Claude answer on its own.",
    kinds: [],
    connect: { type: "signin", note: "Needs a Facebook Page. Facebook lets a Page answer within 24 hours of a person's last message, so messages show up in your Inbox within minutes." },
  },
  slack: {
    id: "slack",
    name: "Slack",
    category: "Team chat",
    role: "channel",
    does: "Shows each new draft with Approve and Deny buttons, so your team decides without leaving Slack. Also posts your launch updates.",
    kinds: ["message"],
    connect: {
      type: "fields",
      fields: [
        {
          name: "url",
          label: "Incoming webhook URL",
          placeholder: "https://hooks.slack.com/services/...",
          hint: "Create an app, turn on Incoming Webhooks, then add a webhook to your channel. The Approve and Deny buttons need Sign in with Slack instead.",
          secret: true,
          hosts: SLACK_HOSTS,
          links: [{ text: "Get it in Slack", href: "https://api.slack.com/apps" }],
        },
      ],
    },
    limit: 3000,
    audience: "team",
  },
  teams: {
    id: "teams",
    name: "Microsoft Teams",
    category: "Team chat",
    role: "channel",
    does: "Briefs your team in a Teams channel.",
    kinds: ["message"],
    connect: {
      type: "fields",
      fields: [
        {
          name: "url",
          label: "Workflow webhook URL",
          placeholder: "https://...powerplatform.com/...",
          hint: "In the channel, open Workflows and choose Send webhook alerts to a channel.",
          links: [{ text: "How to get it in Teams", href: "https://support.microsoft.com/en-us/teams/apps-service/create-incoming-webhooks-with-workflows-for-microsoft-teams" }],
          secret: true,
          hosts: TEAMS_HOSTS,
        },
      ],
    },
    limit: 4000,
    audience: "team",
  },
  discord: {
    id: "discord",
    name: "Discord",
    category: "Community",
    role: "channel",
    does: "Warms up your community with teasers and the launch announcement.",
    kinds: ["message"],
    connect: {
      type: "fields",
      fields: [
        {
          name: "url",
          label: "Channel webhook URL",
          placeholder: "https://discord.com/api/webhooks/...",
          hint: "Server Settings, Integrations, Webhooks, New Webhook, then Copy Webhook URL.",
          secret: true,
          hosts: DISCORD_HOSTS,
          links: [{ text: "How to get it in Discord", href: "https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks" }],
        },
      ],
    },
    limit: 2000,
    audience: "public",
  },
  telegram: {
    id: "telegram",
    name: "Telegram",
    category: "Community",
    role: "channel",
    does: "Posts updates to your Telegram channel or group, and answers people who message your bot.",
    kinds: ["message"],
    connect: {
      type: "fields",
      fields: [
        { name: "botToken", label: "Bot token", placeholder: "123456:ABC...", hint: "Create a bot with BotFather and add it to your channel as an admin.", secret: true, links: [{ text: "Open BotFather", href: "https://t.me/BotFather" }] },
        { name: "chatId", label: "Channel or chat", placeholder: "@yourchannel or -100123..." },
      ],
    },
    limit: 4096,
    audience: "public",
  },
  x: {
    id: "x",
    name: "X",
    category: "Social",
    role: "channel",
    does: "Drafts your teaser, countdown and launch posts.",
    kinds: ["post"],
    connect: { type: "handoff", note: "Approved posts open in X with the text filled in. You publish with one tap.", signIn: "Sign in with X and approved posts go out on their own." },
    limit: 280,
    audience: "public",
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    category: "Social",
    role: "channel",
    does: "Drafts founder posts for your network around the launch.",
    kinds: ["post"],
    connect: { type: "handoff", note: "Approved posts open in LinkedIn with the text filled in. You publish with one tap.", signIn: "Sign in with LinkedIn and approved posts go out on their own." },
    limit: 3000,
    audience: "public",
  },
  threads: {
    id: "threads",
    name: "Threads",
    category: "Social",
    role: "channel",
    does: "Drafts conversational launch posts.",
    kinds: ["post"],
    connect: { type: "handoff", note: "Approved posts open Threads with the text filled in.", signIn: "Sign in with Threads and approved posts go out on their own, with your image when there is one." },
    limit: 500,
    audience: "public",
  },
  bluesky: {
    id: "bluesky",
    name: "Bluesky",
    category: "Social",
    role: "channel",
    does: "Posts to your Bluesky account at the scheduled time, answers replies and mentions, and lets Find people read Bluesky.",
    kinds: ["post"],
    connect: {
      type: "fields",
      fields: [
        { name: "handle", label: "Handle", placeholder: "yourname.bsky.social" },
        { name: "appPassword", label: "App password", placeholder: "xxxx-xxxx-xxxx-xxxx", hint: "Create one in Bluesky under Settings, Privacy and security, App passwords.", secret: true, links: [{ text: "Get it in Bluesky", href: "https://bsky.app/settings/app-passwords" }] },
      ],
    },
    limit: 300,
    audience: "public",
  },
  facebook: {
    id: "facebook",
    name: "Facebook",
    category: "Social",
    role: "channel",
    does: "Drafts launch posts for your Facebook Page.",
    kinds: ["post"],
    connect: { type: "handoff", note: "Approved posts open Facebook with the text ready to paste.", signIn: "Sign in with Facebook, pick your Page, and approved posts go out on it with your image." },
    limit: 5000,
    audience: "public",
  },
  mastodon: {
    id: "mastodon",
    name: "Mastodon",
    category: "Social",
    role: "channel",
    does: "Posts to your Mastodon account at the scheduled time, with your image when there is one, and lets Find people search your server.",
    kinds: ["post"],
    connect: {
      type: "fields",
      fields: [
        { name: "server", label: "Your server", placeholder: "mastodon.social" },
        {
          name: "accessToken",
          label: "Access token",
          hint: "On your server open Preferences, Development, New application. Tick write:statuses, write:media and read:search, save, then open it and copy Your access token.",
          secret: true,
          links: [{ text: "Open it on mastodon.social", href: "https://mastodon.social/settings/applications" }],
        },
      ],
    },
    limit: 500,
    audience: "public",
  },
  pinterest: {
    id: "pinterest",
    name: "Pinterest",
    category: "Social",
    role: "channel",
    does: "Writes Pins that keep bringing people to your link for months: a clear title, then what they get.",
    kinds: ["post"],
    connect: { type: "handoff", note: "Approved Pins open Pinterest with the text ready to paste.", signIn: "Sign in with Pinterest and approved Pins with an image go straight on your board." },
    limit: 500,
    audience: "public",
  },
  postiz: {
    id: "postiz",
    name: "Postiz",
    category: "Social",
    role: "publisher",
    does: "One connection for all your social accounts. Claude posts to X, LinkedIn, Threads, Facebook, Bluesky and Mastodon, and publishes Instagram, TikTok and YouTube clips once you add a video link.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        {
          name: "apiKey",
          label: "API key",
          placeholder: "Postiz API key",
          hint: "Link your social accounts in Postiz first, then copy the key from Settings, Developers, Public API.",
          links: [{ text: "Get it in Postiz", href: "https://platform.postiz.com/settings" }],
          secret: true,
        },
      ],
    },
  },
  buffer: {
    id: "buffer",
    name: "Buffer",
    category: "Social",
    role: "publisher",
    does: "Connect Buffer once and Claude posts to every account you linked there: X, LinkedIn, Threads, Facebook, Instagram, TikTok, YouTube, Bluesky and Mastodon.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        {
          name: "apiKey",
          label: "API key",
          placeholder: "Your Buffer key",
          secret: true,
          hint: "Keep every permission ticked and pick 1 year, so it does not run out next month. Buffer's free plan includes one key.",
          links: [{ text: "Get it in Buffer", href: "https://publish.buffer.com/settings/api" }],
        },
      ],
    },
  },
  instagram: {
    id: "instagram",
    name: "Instagram",
    category: "Video",
    role: "channel",
    does: "Plans reels and posts with a hook, shot list and caption.",
    kinds: ["clip", "post"],
    connect: { type: "handoff", note: "Everything comes with a ready caption, a Canva design and a CapCut script.", signIn: "Sign in with Instagram (a business or creator account) and posts with an image, and reels with a video link, go out on their own." },
    limit: 2200,
    audience: "public",
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    category: "Video",
    role: "channel",
    does: "Plans short videos with a hook, shot list and caption.",
    kinds: ["clip"],
    connect: { type: "handoff", note: "Approved clips open the TikTok uploader with a ready caption and a CapCut script.", signIn: "Sign in with TikTok, add a video link to a clip, and it is posted with the caption." },
    limit: 2200,
    audience: "public",
  },
  youtube: {
    id: "youtube",
    name: "YouTube Shorts",
    category: "Video",
    role: "channel",
    does: "Plans Shorts with a hook, shot list, title and description.",
    kinds: ["clip"],
    connect: { type: "handoff", note: "Approved clips open YouTube Studio with the description ready to paste.", signIn: "Sign in with YouTube, add a video link to a clip, and it is uploaded to your channel. This uses YouTube API Services." },
    limit: 5000,
    audience: "public",
  },
  product_hunt: {
    id: "product_hunt",
    name: "Product Hunt",
    category: "Launch sites",
    role: "channel",
    does: "Writes your listing: name, tagline, description and maker comment.",
    kinds: ["listing"],
    connect: { type: "handoff", note: "Approved listings open Product Hunt's launch form with every field ready to paste." },
    listingLimits: { title: 40, tagline: 60 },
    audience: "public",
  },
  hacker_news: {
    id: "hacker_news",
    name: "Hacker News",
    category: "Launch sites",
    role: "channel",
    does: "Writes a Show HN post that reads like a builder, not an ad.",
    kinds: ["listing"],
    connect: { type: "handoff", note: "Approved posts open the Hacker News submit page with the title and link filled in." },
    listingLimits: { title: 80 },
    audience: "public",
  },
  reddit: {
    id: "reddit",
    name: "Reddit",
    category: "Launch sites",
    role: "channel",
    does: "Writes community posts that follow subreddit norms.",
    kinds: ["listing"],
    connect: { type: "handoff", note: "Approved posts open Reddit's submit page with the title and text filled in." },
    listingLimits: { title: 300 },
    audience: "public",
  },
  wordpress: {
    id: "wordpress",
    name: "WordPress",
    category: "Blog",
    role: "channel",
    does: "Writes launch articles and saves them as drafts on your WordPress site.",
    kinds: ["article"],
    connect: {
      type: "fields",
      fields: [
        { name: "site", label: "Site address", placeholder: "https://yourblog.com", hint: "The site you host with WordPress. It has to use https." },
        { name: "username", label: "Username", placeholder: "otto" },
        {
          name: "appPassword",
          label: "Application password",
          placeholder: "abcd efgh ijkl mnop qrst uvwx",
          secret: true,
          hint: "Not your normal password. In WordPress open Users, then Profile, and add one at the bottom of the page.",
          links: [{ text: "How it works", href: "https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/" }],
        },
      ],
    },
    audience: "public",
  },
  devto: {
    id: "devto",
    name: "DEV",
    category: "Blog",
    role: "channel",
    does: "Writes launch articles and saves them as drafts in your DEV account.",
    kinds: ["article"],
    connect: {
      type: "fields",
      fields: [{ name: "apiKey", label: "API key", placeholder: "DEV API key", secret: true, links: [{ text: "Get it in DEV", href: "https://dev.to/settings/extensions" }] }],
    },
    audience: "public",
  },
  medium: {
    id: "medium",
    name: "Medium",
    category: "Blog",
    role: "channel",
    does: "Writes the launch story for your Medium blog.",
    kinds: ["article"],
    connect: { type: "handoff", note: "Approved articles open a new Medium story with the text ready to paste." },
    audience: "public",
  },
  mailchimp: {
    id: "mailchimp",
    name: "Mailchimp",
    category: "Newsletter",
    role: "channel",
    does: "Writes launch newsletters and creates them as campaign drafts for your audience.",
    kinds: ["newsletter"],
    connect: {
      type: "fields",
      fields: [
        { name: "apiKey", label: "API key", placeholder: "xxxxxxxx-us21", secret: true, links: [{ text: "Get it in Mailchimp", href: "https://us1.admin.mailchimp.com/account/api/" }] },
        { name: "audienceId", label: "Audience ID", placeholder: "a1b2c3d4e5", links: [{ text: "Find it in Mailchimp", href: "https://mailchimp.com/help/find-audience-id/" }] },
        { name: "fromName", label: "From name", placeholder: "Otto at Northwind" },
        { name: "replyTo", label: "Reply to email", placeholder: "hello@yourdomain.com" },
      ],
    },
    audience: "public",
  },
  canva: {
    id: "canva",
    name: "Canva",
    category: "Creative",
    role: "creative",
    does: "Creates a design at the right size for each post and clip, ready to edit.",
    kinds: [],
    connect: { type: "canva" },
  },
  capcut: {
    id: "capcut",
    name: "CapCut",
    category: "Creative",
    role: "creative",
    does: "Gets every clip's script and a caption file, so editing starts from a plan.",
    kinds: [],
    connect: { type: "handoff", note: "Each clip gets an Edit in CapCut button and a caption file to import." },
  },
  notion: {
    id: "notion",
    name: "Notion",
    category: "Planning",
    role: "prep",
    does: "Publishes the launch brief, plan and checklist as a Notion page.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        { name: "token", label: "Internal integration secret", placeholder: "ntn_...", secret: true, links: [{ text: "Get it in Notion", href: "https://www.notion.so/profile/integrations" }] },
        { name: "parentPage", label: "Parent page link", placeholder: "https://www.notion.so/Launches-1a2b3c...", hint: "Share this page with your integration first." },
      ],
    },
  },
  linear: {
    id: "linear",
    name: "Linear",
    category: "Planning",
    role: "prep",
    does: "Turns open checklist items into Linear issues with owners and due dates.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        { name: "apiKey", label: "Personal API key", placeholder: "lin_api_...", secret: true, links: [{ text: "Get it in Linear", href: "https://linear.app/settings/account/security" }] },
        { name: "teamKey", label: "Team key", placeholder: "ENG", optional: true, hint: "Leave empty to use your first team." },
      ],
    },
  },
  trello: {
    id: "trello",
    name: "Trello",
    category: "Planning",
    role: "prep",
    does: "Turns open checklist items into Trello cards with due dates.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        { name: "board", label: "Board link", placeholder: "https://trello.com/b/AbCd1234/launch" },
        { name: "list", label: "List name", placeholder: "To Do", optional: true, hint: "Leave empty to use the first list on the board." },
        { name: "apiKey", label: "API key", secret: true, hint: "Make a Power-Up there, then open API key.", links: [{ text: "Get it in Trello", href: "https://trello.com/apps/admin" }] },
        { name: "token", label: "Token", secret: true, hint: "On the same page, press Token next to the key and allow it.", links: [{ text: "Get it in Trello", href: "https://trello.com/apps/admin" }] },
      ],
    },
  },
  asana: {
    id: "asana",
    name: "Asana",
    category: "Planning",
    role: "prep",
    does: "Turns open checklist items into Asana tasks with due dates.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        { name: "token", label: "Personal access token", secret: true, links: [{ text: "Get it in Asana", href: "https://app.asana.com/0/my-apps" }] },
        { name: "project", label: "Project link", placeholder: "https://app.asana.com/1/123/project/456/list", hint: "Open the project in Asana and copy the address." },
      ],
    },
  },
  clickup: {
    id: "clickup",
    name: "ClickUp",
    category: "Planning",
    role: "prep",
    does: "Turns open checklist items into ClickUp tasks with due dates.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        { name: "token", label: "API token", placeholder: "pk_...", secret: true, links: [{ text: "Get it in ClickUp", href: "https://app.clickup.com/settings/apps" }] },
        { name: "list", label: "List link", placeholder: "https://app.clickup.com/123/v/li/901234567", hint: "In ClickUp, open the list's menu and copy its link." },
      ],
    },
  },
  hubspot: {
    id: "hubspot",
    name: "HubSpot",
    category: "Sales",
    role: "people",
    does: "Adds the people in Sales to HubSpot as contacts, and updates them when you send again.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        {
          name: "token",
          label: "Service key",
          placeholder: "pat-...",
          secret: true,
          hint: "In HubSpot open Development, Keys, Service keys. Add the scopes crm.objects.contacts.read and crm.objects.contacts.write.",
          links: [{ text: "How to make one", href: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys" }],
        },
      ],
    },
  },
  airtable: {
    id: "airtable",
    name: "Airtable",
    category: "Sales",
    role: "people",
    does: "Puts the people in Sales in an Airtable table: who they are, what was sent and who replied. Send again to update it.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        {
          name: "token",
          label: "Personal access token",
          placeholder: "pat...",
          secret: true,
          hint: "Add your base to the token, and the scopes data.records:write, schema.bases:read and schema.bases:write.",
          links: [{ text: "Get it in Airtable", href: "https://airtable.com/create/tokens" }],
        },
        { name: "base", label: "Base link", placeholder: "https://airtable.com/appAbCd1234efGh56", hint: "Open the base and copy its address. Ignita adds its own table there." },
      ],
    },
  },
  google_sheets: {
    id: "google_sheets",
    name: "Google Sheets",
    category: "Sales",
    role: "people",
    does: "Puts the people in Sales in a Google Sheet: who they are, what was sent and who replied. Send again to update it.",
    kinds: [],
    connect: { type: "google", scope: "sheets" },
  },
  automation: {
    id: "automation",
    name: "Zapier, Make or n8n",
    category: "Automation",
    role: "automation",
    does: "Receives every approved item, so you can send it to any other app.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        {
          name: "url",
          label: "Webhook URL",
          placeholder: "https://hooks.zapier.com/hooks/catch/...",
          secret: true,
          hosts: AUTOMATION_HOSTS,
          links: [
            { text: "Get it in Zapier", href: "https://help.zapier.com/hc/en-us/articles/8496288690317" },
            { text: "Get it in Make", href: "https://apps.make.com/gateway" },
            { text: "Get it in n8n", href: "https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/" },
          ],
        },
      ],
    },
  },
  stripe: {
    id: "stripe",
    name: "Stripe",
    category: "Results",
    role: "metrics",
    does: "Counts new customers since launch for the goal tracker.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        {
          name: "apiKey",
          label: "Restricted key with read access to customers",
          placeholder: "rk_live_...",
          secret: true,
          links: [{ text: "Create it in Stripe", href: "https://dashboard.stripe.com/apikeys" }],
        },
      ],
    },
  },
  google_analytics: {
    id: "google_analytics",
    name: "Google Analytics",
    category: "Results",
    role: "metrics",
    does: "Counts people who visited your site since launch for the goal tracker.",
    kinds: [],
    connect: { type: "google", scope: "analytics" },
  },
  plausible: {
    id: "plausible",
    name: "Plausible",
    category: "Results",
    role: "metrics",
    does: "Counts visitors since launch for the goal tracker.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        { name: "apiKey", label: "Stats API key", secret: true, links: [{ text: "Get it in Plausible", href: "https://plausible.io/settings/api-keys" }] },
        { name: "siteId", label: "Site domain", placeholder: "yourdomain.com" },
      ],
    },
  },
  calendly: {
    id: "calendly",
    name: "Calendly",
    category: "Results",
    role: "metrics",
    does: "Counts meetings booked since launch for the goal tracker.",
    kinds: [],
    connect: {
      type: "fields",
      fields: [
        {
          name: "token",
          label: "Personal access token",
          secret: true,
          hint: "Tick the scopes users:read and scheduled_events:read.",
          links: [{ text: "Get it in Calendly", href: "https://calendly.com/app/developer?tab=personal_access_tokens" }],
        },
      ],
    },
  },
};

export const CATEGORY_ORDER: Category[] = [
  "Email",
  "Calendar",
  "Customer chat",
  "Team chat",
  "Community",
  "Social",
  "Video",
  "Launch sites",
  "Blog",
  "Newsletter",
  "Creative",
  "Planning",
  "Sales",
  "Automation",
  "Results",
];

export const KIND_LABEL: Record<ActionKind, string> = {
  post: "Post",
  email: "Email",
  event: "Calendar event",
  message: "Message",
  clip: "Clip",
  listing: "Listing",
  article: "Article",
  newsletter: "Newsletter",
};

export function integrationName(id: IntegrationId): string {
  return CATALOG[id].name;
}

/** Tools switched off for now: hidden everywhere, never planned, drafted or sent. */
export const DISABLED_TOOLS: readonly IntegrationId[] = [];

export function isEnabled(id: IntegrationId): boolean {
  return !DISABLED_TOOLS.includes(id);
}

/** Tools that can appear in a launch plan. */
export function isChannel(id: IntegrationId): boolean {
  return CATALOG[id].role === "channel" && isEnabled(id);
}

export function sortByCategory(ids: IntegrationId[]): IntegrationId[] {
  return [...ids].sort((a, b) => CATEGORY_ORDER.indexOf(CATALOG[a].category) - CATEGORY_ORDER.indexOf(CATALOG[b].category));
}

/** Canva design size for a channel's posts and clips. */
export function designSize(id: IntegrationId, kind: ActionKind): { width: number; height: number; label: string } {
  if (kind === "clip") return { width: 1080, height: 1920, label: "Vertical video" };
  switch (id) {
    case "instagram":
      return { width: 1080, height: 1350, label: "Instagram post" };
    case "pinterest":
      return { width: 1000, height: 1500, label: "Pin" };
    case "linkedin":
      return { width: 1200, height: 627, label: "LinkedIn image" };
    case "product_hunt":
      return { width: 1270, height: 760, label: "Product Hunt gallery" };
    case "mailchimp":
      return { width: 1200, height: 600, label: "Email header" };
    case "wordpress":
    case "devto":
    case "medium":
      return { width: 1000, height: 420, label: "Article cover" };
    default:
      return { width: 1600, height: 900, label: "Social image" };
  }
}

/** Tools that post to many social accounts through one connection, in the order Ignita tries them. */
export const PUBLISHERS = ["postiz", "buffer"] as const satisfies readonly IntegrationId[];
export type Publisher = (typeof PUBLISHERS)[number];

/** Channels Postiz and Buffer post for automatically once one of them is connected. */
export const PUBLISHER_CHANNELS: readonly IntegrationId[] = ["x", "linkedin", "threads", "facebook", "bluesky", "mastodon", "instagram", "tiktok", "youtube"];

/** Tools that can also be connected by signing in on their own website, next to pasting a key. */
export const SIGN_IN_TOOLS = ["slack", "discord", "notion", "linear", "mailchimp", "linkedin", "x", "facebook", "instagram", "threads", "tiktok", "youtube", "pinterest", "messenger", "outlook"] as const satisfies readonly IntegrationId[];
export type SignInTool = (typeof SIGN_IN_TOOLS)[number];

/** Tools that open for the person to post in, until they sign in there. Then Ignita posts for them. */
export const SIGNED_IN_POSTING: readonly IntegrationId[] = ["x", "linkedin", "facebook", "instagram", "threads", "tiktok", "youtube", "pinterest"];

/** TikTok and Pinterest only allow apps that ask the person about every post, so these never send without an OK. */
export const ALWAYS_ASK: readonly IntegrationId[] = ["tiktok", "pinterest"];

/** What this item still needs before a signed in account can post it, or null when nothing is missing. */
export function missingMedia(id: IntegrationId, payload: ActionPayload, hasImage: boolean): "video" | "image" | null {
  if (payload.kind === "clip") return payload.videoUrl ? null : "video";
  return payload.kind === "post" && (id === "instagram" || id === "pinterest") && !hasImage ? "image" : null;
}

/** True when this channel would need a manual step that connecting Postiz or Buffer removes. */
export function publisherWouldAutomate(id: IntegrationId, publisherConnected: boolean): boolean {
  return !publisherConnected && CATALOG[id].connect.type === "handoff" && PUBLISHER_CHANNELS.includes(id);
}
