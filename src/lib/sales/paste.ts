/**
 * Turns what a founder copies from a search page on Facebook, Reddit, TikTok or
 * anywhere else into plain text that keeps each person's link. No server code,
 * so the paste box can use it in the browser.
 */

/** About 300 posts. More than that in one paste is cut. */
export const PASTE_MAX = 60_000;
export const PASTE_MIN = 40;

/** Query parts that name a post or a person. Everything else on these sites is tracking. */
const KEEP = ["id", "story_fbid", "fbid", "comment_id", "v", "lc"];
const SOCIAL = /(^|\.)(facebook\.com|instagram\.com|threads\.(net|com)|tiktok\.com|x\.com|twitter\.com|linkedin\.com|reddit\.com|youtube\.com|ycombinator\.com)$/i;

/** The same link without tracking parts, or null when it is not a web link. */
export function cleanLink(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.hash = "";
  if (SOCIAL.test(url.hostname)) {
    for (const key of [...url.searchParams.keys()]) if (!KEEP.includes(key)) url.searchParams.delete(key);
  }
  return url.toString().replace(/\/$/, "");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  const point = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => point(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n: string) => point(Number(n)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

/** Copied page content as text, with each link written after its words, like: Dana Lee (https://...). */
export function textWithLinks(html: string): string {
  let last = "";
  return decode(
    html
      .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
        const link = cleanLink(decode(href));
        const label = inner.replace(/<[^>]+>/g, " ").trim();
        // A photo and a name often share one link, so the same link twice in a row is written once.
        if (!link || link === last) return ` ${label} `;
        last = link;
        return ` ${label} (${link}) `;
      })
      .replace(/<\/(p|div|section|article|li|h[1-6]|tr|td)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((l) => l.replace(/[^\S\n]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, PASTE_MAX);
}

/** Every link in pasted text, cleaned, so a link Claude returns can be checked against what was really there. */
export function linksIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    const link = cleanLink(m[0].replace(/[.,;:!?]+$/, ""));
    if (link) out.add(link);
  }
  return out;
}
