import { videoUrlAllowed } from "../video-link";
import { requestJson, ToolError } from "./http";

/**
 * Posting to Mastodon with an access token the person makes on their own server.
 * Docs: https://docs.joinmastodon.org/methods/statuses/
 */

export type MastodonSecrets = { server: string; accessToken: string };

/** The server's address as a bare host, from whatever was pasted: a host, a link or @name@server. Null when it is not a public site. */
export function mastodonServer(input: string): string | null {
  const text = input.trim().toLowerCase();
  const host = text.includes("@") && !text.includes("/") ? text.split("@").pop()! : text.replace(/^https?:\/\//, "").split(/[/?#]/)[0]!;
  // The same rules as a clip's video link: https on a public name, never an address inside a network.
  return /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(host) && videoUrlAllowed(`https://${host}/`) ? host : null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Uploads a picture and waits until the server has finished with it. */
async function mastodonImage(s: MastodonSecrets, image: { bytes: Buffer; mime: string; alt: string }, pollMs: number): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(image.bytes)], { type: image.mime }), image.mime === "image/png" ? "image.png" : "image.jpg");
  if (image.alt) form.append("description", image.alt.slice(0, 1500));
  const headers = { authorization: `Bearer ${s.accessToken}` };
  let res: Response;
  try {
    // A redirect could point somewhere the server check did not see, so none are followed.
    res = await fetch(`https://${s.server}/api/v2/media`, { method: "POST", headers, body: form, redirect: "error", signal: AbortSignal.timeout(60_000) });
  } catch (err) {
    throw new ToolError(`Mastodon could not be reached. ${err instanceof Error ? err.message : ""}`.trim());
  }
  const json = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
  if (!res.ok || !json?.id) throw new ToolError(`Mastodon did not take the image (${res.status}). ${json?.error ?? ""}`.trim(), res.status);
  for (let i = 0; res.status === 202 && i < 15; i++) {
    await wait(pollMs);
    const check = await fetch(`https://${s.server}/api/v1/media/${encodeURIComponent(json.id)}`, { headers, redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (check?.status === 200) return json.id;
    if (check && !check.ok) throw new ToolError("Mastodon could not process the image. Try another one.");
  }
  return json.id;
}

/** Posts publicly. The key makes a repeat of the same item return the first post instead of a second one. */
export async function mastodonPost(
  s: MastodonSecrets,
  text: string,
  opts: { key: string; image?: { bytes: Buffer; mime: string; alt: string }; pollMs?: number },
): Promise<{ id: string; url: string }> {
  const media = opts.image ? await mastodonImage(s, opts.image, opts.pollMs ?? 2000) : null;
  const post = await requestJson<{ id?: string; url?: string | null }>("Mastodon", `https://${s.server}/api/v1/statuses`, {
    headers: { authorization: `Bearer ${s.accessToken}`, "idempotency-key": opts.key },
    form: { status: text, visibility: "public", ...(media ? { "media_ids[]": media } : {}) },
    redirect: "error",
  });
  if (!post?.id) throw new ToolError("Mastodon did not return the new post.");
  return { id: post.id, url: post.url ?? `https://${s.server}` };
}
