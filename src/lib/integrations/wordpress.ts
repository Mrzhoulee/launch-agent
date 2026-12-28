import type { ArticlePayload } from "../types";
import { videoUrlAllowed } from "../video-link";
import { requestJson, ToolError } from "./http";

/** WordPress sites, with an application password. Articles are saved as drafts. */

export type WordPressSecrets = { site: string; username: string; appPassword: string };

/** The site's address without the admin part, or null when it is not a public https address. */
export function wordpressSite(raw: string): string | null {
  const typed = raw.trim();
  const url = /^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`;
  if (!videoUrlAllowed(url)) return null;
  const u = new URL(url);
  const path = u.pathname.replace(/\/(wp-admin|wp-login\.php|wp-json)(\/.*)?$/i, "").replace(/\/+$/, "");
  return `${u.origin}${path}`;
}

const auth = (s: WordPressSecrets) => ({ authorization: `Basic ${Buffer.from(`${s.username}:${s.appPassword}`, "utf8").toString("base64")}` });

/** Checks the login and returns the name on the account. */
export async function wordpressCheck(s: WordPressSecrets): Promise<string> {
  let me: { id?: number; name?: string } | undefined;
  try {
    me = await requestJson("WordPress", `${s.site}/wp-json/wp/v2/users/me`, { headers: auth(s), redirect: "error" });
  } catch (err) {
    const status = err instanceof ToolError ? err.status : undefined;
    if (status === 401 || status === 403) throw new ToolError("WordPress did not accept that username and application password.", status);
    if (status === 404) throw new ToolError("No WordPress was found at that address, or its REST API is turned off.", status);
    if (status === undefined) throw new ToolError("That site could not be reached. Use the exact address it opens on, with or without www.");
    throw err;
  }
  if (!me?.id) throw new ToolError("No WordPress was found at that address, or its REST API is turned off.");
  return me.name ?? s.username;
}

export async function wordpressDraft(s: WordPressSecrets, article: ArticlePayload): Promise<{ id: number; url: string }> {
  const post = await requestJson<{ id?: number }>("WordPress", `${s.site}/wp-json/wp/v2/posts`, {
    headers: auth(s),
    body: { title: article.title, content: markdownHtml(article.body), status: "draft" },
    redirect: "error",
  });
  if (!post?.id) throw new ToolError("WordPress did not return the new draft.");
  return { id: post.id, url: `${s.site}/wp-admin/post.php?post=${post.id}&action=edit` };
}

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Bold, italics, code and links inside one line. The text is escaped first, so nothing in it can become markup. */
function inline(raw: string): string {
  return escapeHtml(raw)
    .split(/(`[^`]+`)/)
    .map((part) =>
      /^`[^`]+`$/.test(part)
        ? `<code>${part.slice(1, -1)}</code>`
        : part
            .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
            .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,!?:;])/g, '$1<a href="$2">$2</a>')
            .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
            .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, "$1<em>$2</em>"),
    )
    .join("");
}

/** Turns the Markdown Claude writes into the plain HTML WordPress stores: headings, lists, quotes, code and paragraphs. */
export function markdownHtml(markdown: string): string {
  const out: string[] = [];
  let paragraph: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => {
    if (paragraph.length) out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`);
    paragraph = [];
    list = null;
  };

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^```/.test(line.trim())) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^```/.test(lines[i]!.trim())) code.push(lines[i]!);
      out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const item = line.match(/^\s*(?:([-*+])|\d+[.)])\s+(.+)$/);
    const quote = line.match(/^>\s?(.*)$/);
    if (!line.trim()) flush();
    else if (heading) {
      flush();
      // The post's title is the page's only h1.
      const level = Math.max(2, heading[1]!.length);
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
    } else if (item) {
      const tag = item[1] ? "ul" : "ol";
      if (paragraph.length || (list && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      list.items.push(item[2]!);
    } else if (quote) {
      flush();
      out.push(`<blockquote><p>${inline(quote[1]!)}</p></blockquote>`);
    } else {
      if (list) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return out.join("\n");
}
