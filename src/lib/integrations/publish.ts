import type { ArticlePayload, EmailPayload, NewsletterPayload } from "../types";
import { requestJson, ToolError } from "./http";

/** Tools that publish for real: Bluesky, DEV, Mailchimp and Resend. */

// Bluesky

const BSKY = "https://bsky.social/xrpc";

/** Makes URLs in a post clickable. Bluesky needs byte offsets, not character offsets. */
export function linkFacets(text: string) {
  const encoder = new TextEncoder();
  const facets: Array<{ index: { byteStart: number; byteEnd: number }; features: Array<{ $type: string; uri: string }> }> = [];
  for (const match of text.matchAll(/https?:\/\/[^\s)]+[^\s).,!?:;'"]/g)) {
    const start = match.index ?? 0;
    const byteStart = encoder.encode(text.slice(0, start)).length;
    const byteEnd = byteStart + encoder.encode(match[0]).length;
    facets.push({ index: { byteStart, byteEnd }, features: [{ $type: "app.bsky.richtext.facet#link", uri: match[0] }] });
  }
  return facets;
}

export async function blueskyPost(handle: string, appPassword: string, text: string): Promise<{ url: string; uri: string }> {
  const session = await requestJson<{ accessJwt: string; did: string; handle: string }>("Bluesky", `${BSKY}/com.atproto.server.createSession`, {
    body: { identifier: handle, password: appPassword },
  });
  const facets = linkFacets(text);
  const created = await requestJson<{ uri: string; cid: string }>("Bluesky", `${BSKY}/com.atproto.repo.createRecord`, {
    headers: { authorization: `Bearer ${session.accessJwt}` },
    body: {
      repo: session.did,
      collection: "app.bsky.feed.post",
      record: {
        $type: "app.bsky.feed.post",
        text,
        createdAt: new Date().toISOString(),
        ...(facets.length ? { facets } : {}),
      },
    },
  });
  const rkey = created.uri.split("/").pop();
  return { uri: created.uri, url: `https://bsky.app/profile/${session.handle}/post/${rkey}` };
}

/** Copying a handle from the Bluesky phone app brings invisible direction marks along, and Bluesky then refuses the sign in. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

/** A handle as Bluesky wants it, like yourname.bsky.social, from what a person pasted. */
export function blueskyHandle(pasted: string): string {
  const handle = pasted.replace(INVISIBLE, "").trim().replace(/^@/, "");
  return handle && !/[.@]/.test(handle) ? `${handle}.bsky.social` : handle;
}

export type BlueskySession = { accessJwt: string; did: string; handle: string };

export function blueskySession(handle: string, appPassword: string): Promise<BlueskySession> {
  return requestJson<BlueskySession>("Bluesky", `${BSKY}/com.atproto.server.createSession`, { body: { identifier: handle, password: appPassword } });
}

export type BlueskyNotification = {
  uri: string;
  cid: string;
  reason: string;
  indexedAt: string;
  author: { did: string; handle: string; displayName?: string };
  record: { text?: string; reply?: { root?: { uri: string; cid: string } } };
};

/** Replies, mentions and quotes of your posts, newest first. */
export async function blueskyNotifications(session: BlueskySession, limit = 40): Promise<BlueskyNotification[]> {
  const res = await requestJson<{ notifications: BlueskyNotification[] }>("Bluesky", `${BSKY}/app.bsky.notification.listNotifications?limit=${limit}`, {
    headers: { authorization: `Bearer ${session.accessJwt}` },
  });
  return (res.notifications ?? []).filter((n) => ["reply", "mention", "quote"].includes(n.reason) && n.author.did !== session.did);
}

export async function blueskyReply(
  session: BlueskySession,
  text: string,
  parent: { uri: string; cid: string },
  root: { uri: string; cid: string },
): Promise<{ url: string; uri: string }> {
  const facets = linkFacets(text);
  const created = await requestJson<{ uri: string; cid: string }>("Bluesky", `${BSKY}/com.atproto.repo.createRecord`, {
    headers: { authorization: `Bearer ${session.accessJwt}` },
    body: {
      repo: session.did,
      collection: "app.bsky.feed.post",
      record: {
        $type: "app.bsky.feed.post",
        text,
        createdAt: new Date().toISOString(),
        reply: { root, parent },
        ...(facets.length ? { facets } : {}),
      },
    },
  });
  const rkey = created.uri.split("/").pop();
  return { uri: created.uri, url: `https://bsky.app/profile/${session.handle}/post/${rkey}` };
}

// DEV (Forem)

export async function devtoDraft(apiKey: string, article: ArticlePayload): Promise<{ id: number; url: string }> {
  const res = await requestJson<{ id: number; url: string }>("DEV", "https://dev.to/api/articles", {
    headers: { "api-key": apiKey, accept: "application/vnd.forem.api-v1+json" },
    body: {
      article: {
        title: article.title,
        body_markdown: article.body,
        published: false,
        tags: article.tags
          .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ""))
          .filter(Boolean)
          .slice(0, 4),
      },
    },
  });
  return { id: res.id, url: "https://dev.to/dashboard" };
}

// Mailchimp

/** A pasted API key, or a sign in on Mailchimp's website (accessToken and dc). */
export type MailchimpSecrets = { apiKey?: string; accessToken?: string; dc?: string; audienceId: string; fromName: string; replyTo: string };

function mailchimpBase(secrets: MailchimpSecrets): string {
  const dc = secrets.accessToken ? secrets.dc : secrets.apiKey?.split("-").pop();
  if (!dc || !/^[a-z]+\d+$/.test(dc)) throw new ToolError("That Mailchimp API key is missing its data center suffix, such as -us21.");
  return `https://${dc}.api.mailchimp.com/3.0`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function newsletterHtml(body: string): string {
  const linked = (line: string) => escapeHtml(line).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px;line-height:1.55">${p.split("\n").map(linked).join("<br>")}</p>`)
    .join("");
  return `<div style="font-family:Helvetica,Arial,sans-serif;font-size:16px;color:#141b24;max-width:600px">${paragraphs}</div>`;
}

export async function mailchimpDraft(secrets: MailchimpSecrets, newsletter: NewsletterPayload, title: string): Promise<{ id: string; url: string }> {
  const base = mailchimpBase(secrets);
  const auth = {
    authorization: secrets.accessToken ? `Bearer ${secrets.accessToken}` : `Basic ${Buffer.from(`launchagent:${secrets.apiKey ?? ""}`).toString("base64")}`,
  };
  const campaign = await requestJson<{ id: string; web_id: number }>("Mailchimp", `${base}/campaigns`, {
    headers: auth,
    body: {
      type: "regular",
      recipients: { list_id: secrets.audienceId },
      settings: {
        subject_line: newsletter.subject,
        preview_text: newsletter.previewText,
        title,
        from_name: secrets.fromName,
        reply_to: secrets.replyTo,
      },
    },
  });
  await requestJson("Mailchimp", `${base}/campaigns/${campaign.id}/content`, {
    method: "PUT",
    headers: auth,
    body: { plain_text: newsletter.body, html: newsletterHtml(newsletter.body) },
  });
  const dc = base.split("//")[1]?.split(".")[0];
  return { id: campaign.id, url: `https://${dc}.admin.mailchimp.com/campaigns/edit?id=${campaign.web_id}` };
}

// Resend

export type ResendSecrets = { apiKey: string; from: string };

export async function resendSend(secrets: ResendSecrets, email: EmailPayload): Promise<{ id: string }> {
  if (!email.to) throw new ToolError("Resend needs a recipient. Add contacts to the launch.");
  return requestJson<{ id: string }>("Resend", "https://api.resend.com/emails", {
    headers: { authorization: `Bearer ${secrets.apiKey}` },
    body: {
      from: secrets.from,
      to: [email.toName ? `${email.toName.replace(/[<>"]/g, "")} <${email.to}>` : email.to],
      subject: email.subject.replace(/[\r\n]+/g, " "),
      text: email.body,
    },
  });
}
