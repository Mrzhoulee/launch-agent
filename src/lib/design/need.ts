import type { ActionKind, IntegrationId } from "../types";

/** This file has no server code so the Queue can use it. */

/** always: the piece needs a picture. maybe: Claude decides, because plain text often does better there. never: no picture fits. */
export function designNeed(id: IntegrationId, kind: ActionKind): "always" | "maybe" | "never" {
  if (kind === "clip" || kind === "newsletter" || kind === "article") return "always";
  if (kind === "listing") return id === "product_hunt" ? "always" : "never";
  if (kind !== "post") return "never";
  return id === "facebook" || id === "instagram" || id === "linkedin" || id === "pinterest" ? "always" : "maybe";
}

/** With their own connection, Ignita posts text to these and leaves the picture out. Buffer and Postiz do send it. */
export const TEXT_ONLY: readonly IntegrationId[] = ["x", "bluesky"];
