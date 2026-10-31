import { z } from "zod";
import { isDate, isTime } from "./time";
import type { ActionPayload } from "./types";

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
    caption: z.string().trim().max(2200),
    shots: z.array(z.string().trim()).transform((s) => s.filter(Boolean)),
    lengthSeconds: z.coerce.number().int().min(5).max(180),
  }),
]);

export function parseEditedPayload(input: unknown): { ok: true; payload: ActionPayload } | { ok: false; error: string } {
  const result = payloadSchema.safeParse(input);
  if (result.success) return { ok: true, payload: result.data };
  return { ok: false, error: result.error.issues[0]?.message ?? "That edit could not be saved." };
}
