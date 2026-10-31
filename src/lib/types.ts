export const INTEGRATION_IDS = [
  "gmail",
  "google_calendar",
  "slack",
  "discord",
  "x",
  "linkedin",
  "instagram",
  "tiktok",
] as const;

export type IntegrationId = (typeof INTEGRATION_IDS)[number];

export const ACTION_KINDS = ["post", "email", "event", "message", "clip"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export type Trust = "ask" | "auto";

export type Contact = {
  name: string;
  email: string;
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

export type ActionPayload =
  | PostPayload
  | EmailPayload
  | EventPayload
  | MessagePayload
  | ClipPayload;

export type ActionResult = {
  /** True when demo mode stood in for a tool that is not connected. */
  simulated?: boolean;
  /** Link to the thing that was created (sent email, calendar event). */
  url?: string;
  /** For tools without a posting API: a link that opens the composer with the draft filled in. */
  handoffUrl?: string;
  externalId?: string;
  note?: string;
};

export type ActionStatus =
  | "pending"
  | "approved"
  | "executing"
  | "executed"
  | "rejected"
  | "failed";

export type TaskStatus = "planned" | "drafted" | "skipped";

export type LaunchStatus = "active" | "paused" | "done";
