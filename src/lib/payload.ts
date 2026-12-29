import { z } from "zod";
import { videoUrlAllowed } from "./video-link";
import { isDate, isTime } from "./time";
import { TIKTOK_PRIVACY, YOUTUBE_PRIVACY, type ActionPayload } from "./types";

/** How Reddit names a community, without r/. */
export const SUBREDDIT = /^[A-Za-z0-9][A-Za-z0-9_]{1,20}$/;

/** Validates a draft after a person edits it in the queue. */
const payloadSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("post"), text: z.string().trim().min(1, "Write something to post.").max(5000) }),
  z.object({ kind: z.literal("message"), text: z.string().trim().min(1, "Write a message.").max(5000) }),
  z.object({
    kind: z.literal("email"),
    to: z.string().trim(),
    toName: z.string().trim(),
    subject: z.string().trim().min(1, "Add a subject.").max(300),
    body: z.string().trim().min(1, "Write the email.").max(20_000),
  }),
  z.object({
    kind: z.literal("event"),
    title: z.string().trim().min(1, "Add a title.").max(300),
    description: z.string().trim().max(5000),
    date: z.string().refine(isDate, "Use a real date."),
    time: z.string().refine(isTime, "Use a time like 09:30."),
    durationMinutes: z.coerce.number().int().min(15).max(480),
    attendees: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("clip"),
    hook: z.string().trim().min(1, "Add a hook.").max(500),
    caption: z.string().trim().max(5000),
    shots: z.array(z.string().trim()).transform((s) => s.filter(Boolean)),
    lengthSeconds: z.coerce.number().int().min(5).max(180),
    videoUrl: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .transform((v) => v || undefined)
      .refine((v) => v === undefined || videoUrlAllowed(v), "Use a public https link to the video file."),
    tiktok: z
      .object({
        privacy: z.enum(TIKTOK_PRIVACY).optional(),
        comment: z.boolean().optional(),
        duet: z.boolean().optional(),
        stitch: z.boolean().optional(),
        promotes: z.boolean().optional(),
        yourBrand: z.boolean().optional(),
        brandedContent: z.boolean().optional(),
      })
      .optional(),
    youtube: z
      .object({
        title: z.string().trim().max(500).optional(),
        privacy: z.enum(YOUTUBE_PRIVACY).optional(),
        madeForKids: z.boolean().optional(),
      })
      .optional(),
  }),
  z.object({
    kind: z.literal("listing"),
    title: z.string().trim().min(1, "Add a title.").max(300),
    tagline: z.string().trim().max(300),
    body: z.string().trim().max(10_000),
    firstComment: z.string().trim().max(5000),
    subreddit: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ?? "").replace(/^\/?r\//i, "") || undefined)
      .refine((v) => v === undefined || SUBREDDIT.test(v), "Use the community's name as it is on Reddit, like r/startups."),
  }),
  z.object({
    kind: z.literal("article"),
    title: z.string().trim().min(1, "Add a title.").max(300),
    body: z.string().trim().min(1, "Write the article.").max(100_000),
    tags: z.array(z.string().trim()).max(4),
  }),
  z.object({
    kind: z.literal("newsletter"),
    subject: z.string().trim().min(1, "Add a subject.").max(300),
    previewText: z.string().trim().max(300),
    body: z.string().trim().min(1, "Write the newsletter.").max(50_000),
  }),
]);

export function parseEditedPayload(input: unknown): { ok: true; payload: ActionPayload } | { ok: false; error: string } {
  const result = payloadSchema.safeParse(input);
  if (result.success) return { ok: true, payload: result.data as ActionPayload };
  return { ok: false, error: result.error.issues[0]?.message ?? "That edit could not be saved." };
}
