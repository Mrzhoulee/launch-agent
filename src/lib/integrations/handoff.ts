import type { ActionPayload, ActionResult, IntegrationId } from "../types";

/**
 * Tools without a posting API worth using. Approving produces a link that opens
 * the right page with the draft filled in, so publishing is one tap.
 */

const enc = encodeURIComponent;

function firstUrl(text: string): string | null {
  return text.match(/https?:\/\/[^\s)]+/)?.[0] ?? null;
}

export function handoff(id: IntegrationId, payload: ActionPayload): ActionResult {
  switch (payload.kind) {
    case "post": {
      const t = enc(payload.text);
      if (id === "x") return { handoffUrl: `https://x.com/intent/post?text=${t}`, note: "Ready to publish in X." };
      if (id === "linkedin") return { handoffUrl: `https://www.linkedin.com/feed/?shareActive=true&text=${t}`, note: "Ready to publish in LinkedIn." };
      if (id === "threads") return { handoffUrl: `https://www.threads.net/intent/post?text=${t}`, note: "Ready to publish in Threads." };
      if (id === "instagram") return { handoffUrl: "https://www.instagram.com/", note: "Caption ready. Post it in Instagram." };
      if (id === "pinterest") return { handoffUrl: "https://www.pinterest.com/pin-creation-tool/", note: "Text ready. Add your image and paste it on Pinterest." };
      if (id === "facebook") return { handoffUrl: "https://www.facebook.com/", note: "Post ready. Paste it on your Facebook Page." };
      break;
    }
    case "clip": {
      if (id === "tiktok") return { handoffUrl: "https://www.tiktok.com/upload", note: "Caption ready. Upload the clip in TikTok." };
      if (id === "youtube") return { handoffUrl: "https://studio.youtube.com/", note: "Description ready. Upload the Short in YouTube Studio." };
      if (id === "instagram") return { handoffUrl: "https://www.instagram.com/", note: "Caption ready. Post the reel in Instagram." };
      break;
    }
    case "listing": {
      if (id === "product_hunt") {
        return { handoffUrl: "https://www.producthunt.com/posts/new", note: "Listing ready. Paste each field into Product Hunt." };
      }
      if (id === "hacker_news") {
        const link = firstUrl(`${payload.body} ${payload.firstComment}`);
        const url = link
          ? `https://news.ycombinator.com/submitlink?u=${enc(link)}&t=${enc(payload.title)}`
          : `https://news.ycombinator.com/submit`;
        return { handoffUrl: url, note: "Ready to submit. Post the first comment right after." };
      }
      if (id === "reddit") {
        const where = payload.subreddit ? `r/${enc(payload.subreddit)}/` : "";
        return {
          handoffUrl: `https://www.reddit.com/${where}submit?type=TEXT&title=${enc(payload.title)}&text=${enc(payload.body)}`,
          note: payload.subreddit ? `Ready to post in r/${payload.subreddit}. Read its rules first.` : "Ready to post. Pick the subreddit on Reddit.",
        };
      }
      break;
    }
    case "article": {
      if (id === "medium") return { handoffUrl: "https://medium.com/new-story", note: "Article ready. Paste it into Medium." };
      break;
    }
    default:
      break;
  }
  return { note: "Ready." };
}

/** CapCut opens empty; the script and caption file come with the clip. */
export const CAPCUT_URL = "https://www.capcut.com/editor";
