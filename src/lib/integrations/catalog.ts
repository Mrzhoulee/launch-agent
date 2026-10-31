import type { ActionKind, IntegrationId } from "../types";

/**
 * What each tool is and what the agent does with it.
 * This file has no server code so the UI can import it.
 */

export type Category = "Email" | "Calendar" | "Team chat" | "Community" | "Social" | "Video";

export type ConnectMethod =
  /** OAuth with Google. The agent sends and schedules for real. */
  | { type: "google"; scope: "gmail" | "calendar" }
  /** The user pastes a webhook URL. */
  | { type: "webhook"; label: string; placeholder: string; prefixes: string[] }
  /** No posting API worth using. Approving opens the composer with the draft filled in. */
  | { type: "handoff"; note: string };

export type IntegrationMeta = {
  id: IntegrationId;
  name: string;
  category: Category;
  /** One line on what the agent does with this tool. */
  does: string;
  kinds: ActionKind[];
  connect: ConnectMethod;
  /** Character limit for posts and messages, when the platform has one. */
  limit?: number;
};

export const CATALOG: Record<IntegrationId, IntegrationMeta> = {
  gmail: {
    id: "gmail",
    name: "Gmail",
    category: "Email",
    does: "Writes personal outreach to your contacts and sends it after you approve.",
    kinds: ["email"],
    connect: { type: "google", scope: "gmail" },
  },
  google_calendar: {
    id: "google_calendar",
    name: "Google Calendar",
    category: "Calendar",
    does: "Books launch milestones, team syncs and partner calls.",
    kinds: ["event"],
    connect: { type: "google", scope: "calendar" },
  },
  slack: {
    id: "slack",
    name: "Slack",
    category: "Team chat",
    does: "Keeps your team briefed: kickoff, daily status and launch day callouts.",
    kinds: ["message"],
    connect: {
      type: "webhook",
      label: "Incoming webhook URL",
      placeholder: "https://hooks.slack.com/services/...",
      prefixes: ["https://hooks.slack.com/"],
    },
    limit: 3000,
  },
  discord: {
    id: "discord",
    name: "Discord",
    category: "Community",
    does: "Warms up your community with teasers and the launch announcement.",
    kinds: ["message"],
    connect: {
      type: "webhook",
      label: "Channel webhook URL",
      placeholder: "https://discord.com/api/webhooks/...",
      prefixes: ["https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/"],
    },
    limit: 2000,
  },
  x: {
    id: "x",
    name: "X",
    category: "Social",
    does: "Drafts your teaser, countdown and launch posts.",
    kinds: ["post"],
    connect: {
      type: "handoff",
      note: "Approved posts open in X with the text filled in. You publish with one tap.",
    },
    limit: 280,
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    category: "Social",
    does: "Drafts founder posts for your network around the launch.",
    kinds: ["post"],
    connect: {
      type: "handoff",
      note: "Approved posts open in LinkedIn with the text filled in. You publish with one tap.",
    },
    limit: 3000,
  },
  instagram: {
    id: "instagram",
    name: "Instagram",
    category: "Video",
    does: "Plans short clips with a hook, shot list and caption.",
    kinds: ["clip", "post"],
    connect: {
      type: "handoff",
      note: "Instagram does not allow posting from outside tools. Approved clips come with a ready caption to copy.",
    },
    limit: 2200,
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    category: "Video",
    does: "Plans short clips with a hook, shot list and caption.",
    kinds: ["clip"],
    connect: {
      type: "handoff",
      note: "Approved clips open the TikTok uploader with a ready caption to copy.",
    },
    limit: 2200,
  },
};

export const CATEGORY_ORDER: Category[] = ["Email", "Calendar", "Team chat", "Community", "Social", "Video"];

export const KIND_LABEL: Record<ActionKind, string> = {
  post: "Post",
  email: "Email",
  event: "Calendar event",
  message: "Message",
  clip: "Clip",
};

export function integrationName(id: IntegrationId): string {
  return CATALOG[id].name;
}
