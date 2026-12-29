import { z } from "zod";
import type { ActionKind, ActionPayload, DesignCopy, IntegrationId } from "../types";
import { designNeed } from "./need";

/** The words that go on a design: how Claude writes them, and a safe version of what it wrote. */

const shape = z.object({
  headline: z.string(),
  sub: z.string(),
  points: z.array(z.string()),
});

/** The design part of a draft's answer, or nothing for pieces without a picture. Null is Claude choosing plain text. */
export function designField(id: IntegrationId, kind: ActionKind): { design: z.ZodType<DesignCopy | null> } {
  const need = designNeed(id, kind);
  if (need === "never") return {} as { design: z.ZodType<DesignCopy | null> };
  return { design: need === "maybe" ? shape.nullable() : shape };
}

/** What Claude is told about the design, next to the rules for the draft itself. */
export function designRules(id: IntegrationId, kind: ActionKind): string {
  const need = designNeed(id, kind);
  if (need === "never") return "";
  const points =
    kind === "clip"
      ? "points: the words shown on screen for each shot, in the same order as shots, two to seven words each."
      : id === "product_hunt"
        ? "points: three gallery images after the first, each one line under 60 characters on one thing the product does for people."
        : kind === "post"
          ? "points: leave empty, unless the post is a list. Then two or three points under 45 characters each."
          : "points: leave empty.";
  return [
    need === "maybe"
      ? "Also write design, the words for a picture to go with it, only when a picture makes this post stronger. Set design to null when plain text is better."
      : "Also write design, the words for the picture that goes with it. Claude makes the design from these words.",
    kind === "clip" ? "headline: the hook as shown on the cover, three to nine words." : "headline: three to nine words that make sense with nothing around them. Say the point, not the product name.",
    "sub: one short line under 90 characters that adds the missing detail, or empty.",
    points,
    "No links, hashtags, emojis or placeholders in design, and nothing the draft does not say.",
  ].join("\n");
}

const tidy = (s: string, max: number) => {
  const text = s
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  // Cut at a word, so a design never ends in half of one.
  const cut = text.slice(0, max);
  return (cut.includes(" ") ? cut.slice(0, cut.lastIndexOf(" ")) : cut).replace(/[,;:.\s]+$/, "");
};

const hasGap = (s: string) => /\[[^\]]*\]/.test(s);

/** Claude's design words made safe to print. Null when there is nothing usable, and the design is then built from the draft. */
export function cleanDesign(raw: DesignCopy | null | undefined, kind: ActionKind, banned: string[] = []): DesignCopy | null {
  if (!raw) return null;
  const headline = tidy(raw.headline, 80);
  if (!headline || hasGap(headline)) return null;
  const sub = tidy(raw.sub, 110);
  const copy: DesignCopy = {
    headline,
    sub: hasGap(sub) ? "" : sub,
    points: raw.points
      .map((p) => tidy(p, 70))
      .filter((p) => p && !hasGap(p))
      .slice(0, kind === "clip" ? 8 : 3),
  };
  const all = [copy.headline, copy.sub, ...copy.points].join(" ").toLowerCase();
  return banned.some((w) => w.trim() && all.includes(w.trim().toLowerCase())) ? null : copy;
}

function firstLine(text: string): string {
  const line = text.split("\n").find((l) => l.trim()) ?? "";
  return line.match(/^.{12,}?[.!?](?=\s|$)/)?.[0].replace(/\.$/, "") ?? line;
}

/** A design built from the draft alone, for drafts written before designs existed or when Claude's words could not be used. */
export function designFromDraft(payload: ActionPayload, about: string): DesignCopy {
  const plain = (s: string) => s.replace(/\[[^\]]*\]/g, "").replace(/#\w+/g, "").trim();
  const make = (headline: string, sub: string, points: string[] = []): DesignCopy => ({
    headline: tidy(plain(headline), 80) || tidy(about, 80) || "New",
    sub: tidy(plain(sub), 110),
    points: points.map((p) => tidy(plain(p), 70)).filter(Boolean),
  });
  switch (payload.kind) {
    case "clip":
      return make(payload.hook, "", payload.shots.slice(0, 8).map((s) => s.match(/["“]([^"”]+)["”]/)?.[1] ?? s));
    case "listing":
      return make(payload.tagline || payload.title, payload.tagline ? payload.title : "");
    case "article":
      return make(payload.title, "");
    case "newsletter":
      return make(payload.subject, payload.previewText);
    case "post":
    case "message":
      return make(firstLine(payload.text), "");
    default:
      return make(about, "");
  }
}
