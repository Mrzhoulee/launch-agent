import type { ActionPayload, ClipPayload, IntegrationId, TikTokPrivacy } from "./types";

/**
 * The rules TikTok and YouTube set for apps that post for people: what the person
 * must choose, and what they must be told before they approve.
 * No server code, so the queue shows the same checks the server runs.
 * TikTok: developers.tiktok.com/doc/content-sharing-guidelines
 * YouTube: developers.google.com/youtube/terms/required-minimum-functionality
 */

export const TIKTOK_PRIVACY_LABEL: Record<TikTokPrivacy, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
};

export const YOUTUBE_TITLE_MAX = 100;

/** The clip when this item is a finished video for that platform, or null. */
export function videoClip(id: IntegrationId, payload: ActionPayload, platform: "tiktok" | "youtube"): ClipPayload | null {
  return id === platform && payload.kind === "clip" && payload.videoUrl ? payload : null;
}

/** The title a YouTube upload gets: what the person typed, or the hook. Never shortened or added to. */
export function youtubeTitle(clip: ClipPayload): string {
  return (clip.youtube?.title?.trim() || clip.hook).replace(/\s+/g, " ").trim();
}

/** What is still missing before a video can go to TikTok or YouTube. */
export function videoProblems(id: IntegrationId, payload: ActionPayload): string[] {
  const problems: string[] = [];
  const tiktok = videoClip(id, payload, "tiktok");
  if (tiktok) {
    const t = tiktok.tiktok ?? {};
    if (!t.privacy) problems.push("Choose who can see this video on TikTok before you approve it.");
    if (t.promotes && !t.yourBrand && !t.brandedContent) {
      problems.push("You need to indicate if your content promotes yourself, a third party, or both.");
    }
    if (t.promotes && t.brandedContent && t.privacy === "SELF_ONLY") problems.push("Branded content visibility cannot be set to private.");
  }
  const youtube = videoClip(id, payload, "youtube");
  if (youtube) {
    const title = youtubeTitle(youtube);
    if (title.length > YOUTUBE_TITLE_MAX) problems.push(`The YouTube title is ${title.length - YOUTUBE_TITLE_MAX} characters over the ${YOUTUBE_TITLE_MAX} limit.`);
    if (/[<>]/.test(title + youtube.caption)) problems.push("YouTube does not allow < or > in titles and descriptions.");
  }
  return problems;
}

export type Consent = { before: string; links: { text: string; href: string }[]; note?: string };

const MUSIC = { text: "Music Usage Confirmation", href: "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" };
const BRANDED = { text: "Branded Content Policy", href: "https://www.tiktok.com/legal/page/global/bc-policy/en" };

/** What the person agrees to by approving, shown right above the button. */
export function videoConsent(id: IntegrationId, payload: ActionPayload): Consent | null {
  const tiktok = videoClip(id, payload, "tiktok");
  if (tiktok) {
    const branded = tiktok.tiktok?.promotes && tiktok.tiktok.brandedContent;
    return {
      before: "By posting, you agree to TikTok's",
      links: branded ? [BRANDED, MUSIC] : [MUSIC],
      note: "It can take a few minutes for the video to show on your profile.",
    };
  }
  if (videoClip(id, payload, "youtube")) {
    return {
      before: "By approving, you certify that this video follows YouTube's",
      links: [
        { text: "Terms of Service", href: "https://www.youtube.com/t/terms" },
        { text: "Community Guidelines", href: "https://www.youtube.com/howyoutubeworks/policies/community-guidelines/" },
      ],
      note: "Do not upload anything that breaks someone's copyright or privacy.",
    };
  }
  return null;
}

/** One line on how the video will be posted, for the queue. */
export function videoSummary(id: IntegrationId, payload: ActionPayload): string | null {
  const tiktok = videoClip(id, payload, "tiktok");
  if (tiktok?.tiktok?.privacy) {
    const t = tiktok.tiktok;
    const on = [t.comment && "comments", t.duet && "Duet", t.stitch && "Stitch"].filter(Boolean);
    const label = t.promotes ? (t.brandedContent ? "Labeled Paid partnership." : t.yourBrand ? "Labeled Promotional content." : "") : "";
    return [`Seen by: ${TIKTOK_PRIVACY_LABEL[t.privacy!]}.`, on.length ? `Allows ${on.join(", ")}.` : "Comments, Duet and Stitch off.", label].filter(Boolean).join(" ");
  }
  const youtube = videoClip(id, payload, "youtube");
  if (youtube) {
    const privacy = youtube.youtube?.privacy ?? "public";
    return `Title: ${youtubeTitle(youtube)}. ${privacy[0]!.toUpperCase()}${privacy.slice(1)}.${youtube.youtube?.madeForKids ? " Made for kids." : ""}`;
  }
  return null;
}
