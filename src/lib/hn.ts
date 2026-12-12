import { htmlToText } from "./page-reader";

/** Reads Hacker News threads through the public HN Search API by Algolia. No key needed. */

type HnNode = {
  id: number;
  title: string | null;
  url: string | null;
  text: string | null;
  author: string | null;
  created_at: string;
  parent_id: number | null;
  children: HnNode[];
};

export type HnComment = { id: string; author: string; text: string; createdAt: Date; url: string; topLevel: boolean };
export type HnThread = { id: string; title: string; link: string | null; text: string; comments: HnComment[] };

/** The item id in a news.ycombinator.com/item?id= link, or null. */
export function hnItemId(link: string): string | null {
  try {
    const u = new URL(link);
    if (u.hostname.replace(/^www\./, "") !== "news.ycombinator.com") return null;
    const id = u.searchParams.get("id");
    return id && /^\d{1,12}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export async function hnThread(id: string): Promise<HnThread> {
  const res = await fetch(`https://hn.algolia.com/api/v1/items/${encodeURIComponent(id)}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res) throw new Error("Could not reach Hacker News. Try again in a minute.");
  if (res.status === 404) throw new Error("Hacker News has no thread at that link.");
  if (!res.ok) throw new Error(`Hacker News search returned ${res.status}. Try again in a minute.`);
  const root = (await res.json()) as HnNode;
  const comments: HnComment[] = [];
  const walk = (node: HnNode) => {
    for (const child of node.children ?? []) {
      if (child.author && child.text) {
        comments.push({
          id: String(child.id),
          author: child.author,
          text: htmlToText(child.text).slice(0, 4000),
          createdAt: new Date(child.created_at),
          url: `https://news.ycombinator.com/item?id=${child.id}`,
          topLevel: child.parent_id === root.id,
        });
      }
      walk(child);
    }
  };
  walk(root);
  comments.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return { id: String(root.id), title: root.title ?? "", link: root.url, text: root.text ? htmlToText(root.text) : "", comments };
}
