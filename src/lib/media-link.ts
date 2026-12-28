import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { appUrl } from "./config";

/**
 * Short lived public links to an image sent to Claude. Instagram, Threads and
 * Facebook fetch a post's image from a URL, so they get one of these instead of
 * the signed in /api/media link. The link is signed and expires in an hour.
 */

const TTL_SECONDS = 60 * 60;

function key(): Buffer {
  const secret = process.env.ENCRYPTION_KEY?.trim() || process.env.CRON_SECRET?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") throw new Error("Set ENCRYPTION_KEY on the server to share images with social tools.");
    return createHash("sha256").update("ignita-dev-media-link").digest();
  }
  return createHash("sha256").update(`media-link:${secret}`).digest();
}

function sign(id: string, exp: number): string {
  return createHmac("sha256", key()).update(`${id}.${exp}`).digest("base64url");
}

export function publicMediaUrl(id: string, now: number = Date.now()): string {
  const exp = Math.floor(now / 1000) + TTL_SECONDS;
  return `${appUrl()}/api/media/link/${encodeURIComponent(id)}?exp=${exp}&sig=${sign(id, exp)}`;
}

export function mediaLinkValid(id: string, exp: string | null, sig: string | null, now: number = Date.now()): boolean {
  const e = Number(exp);
  if (!sig || !Number.isInteger(e) || e < Math.floor(now / 1000)) return false;
  const want = Buffer.from(sign(id, e));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
