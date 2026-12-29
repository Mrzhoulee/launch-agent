import { and, eq } from "drizzle-orm";
import { isDemoMode } from "../config";
import { encryptJson } from "../crypto";
import type { Db } from "../db";
import { connections, contacts, type Action, type Connection, type Workspace } from "../db/schema";
import { getConnection, readSecrets } from "../store";
import type { ActionResult, IntegrationId } from "../types";
import { bufferPublish, type BufferSecrets } from "./buffer";
import { CATALOG, PUBLISHER_CHANNELS, PUBLISHERS } from "./catalog";
import { postDiscord, postSlack, postTeams, postTelegram } from "./chat";
import { buildRawEmail, calendarInsert, gmailDraft, gmailSend, refreshIfNeeded, type GoogleSecrets } from "./google";
import { handoff } from "./handoff";
import { mediaFile, postizImage } from "../media";
import { outlookSend, type OutlookSecrets } from "./outlook";
import { postizPublish, type PostizSecrets } from "./postiz";
import { mastodonPost, type MastodonSecrets } from "./mastodon";
import { pinterestApproved, pinterestPin, usablePinterest, type PinterestSecrets } from "./pinterest";
import { requestJson, ToolError } from "./http";
import { toolAllowed } from "../billing/usage";
import { freshToken, linkedinPost, xPost, type LinkedInSecrets, type XSecrets } from "./oauth";
import { publicMediaUrl } from "../media-link";
import { youtubeTitle } from "../video-posting";
import {
  downloadVideo,
  facebookPost,
  instagramPublish,
  threadsPost,
  tiktokPublish,
  youtubeUpload,
  type FacebookSecrets,
  type InstagramSecrets,
  type ThreadsSecrets,
  type TikTokSecrets,
  type YouTubeSecrets,
} from "./social";
import { wordpressDraft, type WordPressSecrets } from "./wordpress";
import { blueskyPost, devtoDraft, mailchimpDraft, resendSend, type MailchimpSecrets, type ResendSecrets } from "./publish";

/** Thrown when a tool needs to be connected before the agent can use it. */
export class NotConnectedError extends Error {}

/** Runs an approved action against the real tool, or simulates it in demo mode. */
export async function executeAction(db: Db, workspace: Workspace, action: Action): Promise<ActionResult> {
  const meta = CATALOG[action.integrationId];
  const payload = action.payload;
  if (!meta.kinds.includes(payload.kind)) throw new Error(`${meta.name} cannot handle a ${payload.kind}.`);

  // Never email someone on the do not contact list, whatever the draft says.
  if (payload.kind === "email" && payload.to) {
    const [blocked] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspace.id), eq(contacts.email, payload.to.toLowerCase()), eq(contacts.doNotContact, true)))
      .limit(1);
    if (blocked) throw new Error(`${payload.to} is on your do not contact list, so nothing was sent.`);
  }

  // A Sales email goes out through Sales, so follow ups, reply tracking and the daily cap keep working.
  if (action.prospectId && payload.kind === "email") {
    const { sendQueuedEmail } = await import("../sales");
    return sendQueuedEmail(db, workspace, action);
  }

  const connection = await getConnection(db, workspace.id, action.integrationId);

  // One Postiz or Buffer connection publishes for every social channel without its own connection.
  if (PUBLISHER_CHANNELS.includes(action.integrationId) && !connection?.connectedAt) {
    const picture = action.assets.find((a) => a.type === "image");
    for (const publisher of PUBLISHERS) {
      if (!toolAllowed(workspace, publisher)) continue;
      const linked = await getConnection(db, workspace.id, publisher);
      const s = linked?.connectedAt ? readSecrets<PostizSecrets & BufferSecrets>(linked) : null;
      if (!s?.apiKey) continue;
      const done =
        publisher === "postiz"
          ? await postizPublish(s, action.integrationId, payload, picture ? () => postizImage(db, workspace.id, s, picture.id) : undefined)
          : await bufferPublish(s, action.integrationId, payload, picture ? publicMediaUrl(picture.id) : undefined);
      if (done) return done;
    }
  }

  // X and LinkedIn signed in on their own websites post directly.
  if ((action.integrationId === "x" || action.integrationId === "linkedin") && connection?.connectedAt && payload.kind === "post") {
    if (action.integrationId === "x") {
      const s = readSecrets<XSecrets>(connection);
      if (s?.accessToken) {
        try {
          const post = await xPost(await freshToken(db, connection, "x", s), payload.text);
          return { externalId: post.id, url: `https://x.com/${s.username}/status/${post.id}`, note: "Posted to X." };
        } catch (err) {
          // Every post is paid from Ignita's own X credits. When they run out, the person can still publish it for free.
          if (!(err instanceof ToolError) || err.status !== 402) throw err;
          console.error("X posting credits ran out. Top up at console.x.com.");
          return { ...handoff("x", payload), note: "X could not take automatic posts just now, so it is ready for you to publish with one tap." };
        }
      }
    } else {
      const s = readSecrets<LinkedInSecrets>(connection);
      if (s?.accessToken) {
        const picture = action.assets.find((a) => a.type === "image");
        const file = picture ? await mediaFile(db, workspace.id, picture.id) : null;
        if (picture && !file) throw new Error("The image for this post was removed. Send one again from Post images, or approve the post without it.");
        const image = file ? { bytes: Buffer.from(file.data, "base64"), alt: file.description } : undefined;
        const post = await linkedinPost(await freshToken(db, connection, "linkedin", s), s.personUrn, payload.text, image);
        return { externalId: post.urn, url: post.url, note: `Posted to LinkedIn${file ? " with your image" : ""}.` };
      }
    }
  }

  // Facebook, Instagram, Threads, TikTok, YouTube and Pinterest signed in on their own websites post through their official APIs.
  if (SOCIAL_TOOLS.has(action.integrationId) && connection?.connectedAt) {
    const done = await postSocial(db, action, connection);
    if (done) return done;
  }

  if (meta.connect.type === "handoff") return handoff(action.integrationId, payload);

  if (!connection?.connectedAt) {
    if (isDemoMode()) return { simulated: true, note: `Simulated. Connect ${meta.name} to do this for real.` };
    throw new NotConnectedError(`Connect ${meta.name} so the agent can use it.`);
  }

  const secrets = <T>() => {
    const s = readSecrets<T>(connection);
    if (!s) throw new NotConnectedError(`Reconnect ${meta.name}.`);
    return s;
  };
  const text = payload.kind === "message" || payload.kind === "post" ? payload.text : "";

  switch (action.integrationId) {
    case "slack":
      await postSlack(secrets<{ url: string }>().url, text);
      return { note: "Posted to Slack." };
    case "teams":
      await postTeams(secrets<{ url: string }>().url, text);
      return { note: "Posted to Microsoft Teams." };
    case "discord":
      await postDiscord(secrets<{ url: string }>().url, text);
      return { note: "Posted to Discord." };
    case "telegram": {
      const s = secrets<{ botToken: string; chatId: string }>();
      await postTelegram(s.botToken, s.chatId, text);
      return { note: `Posted to ${s.chatId}.` };
    }
    case "bluesky": {
      const s = secrets<{ handle: string; appPassword: string }>();
      const post = await blueskyPost(s.handle, s.appPassword, text);
      return { url: post.url, externalId: post.uri, note: "Posted to Bluesky." };
    }
    case "mastodon": {
      const s = secrets<MastodonSecrets>();
      const picture = action.assets.find((a) => a.type === "image");
      const file = picture ? await mediaFile(db, workspace.id, picture.id) : null;
      if (picture && !file) throw new Error("The image for this post was removed. Send one again from Post images, or approve the post without it.");
      const post = await mastodonPost(s, text, {
        key: action.id,
        image: file ? { bytes: Buffer.from(file.data, "base64"), mime: file.mime, alt: file.description } : undefined,
      });
      return { url: post.url, externalId: post.id, note: `Posted to Mastodon${file ? " with your image" : ""}.` };
    }
    case "devto": {
      if (payload.kind !== "article") break;
      const draft = await devtoDraft(secrets<{ apiKey: string }>().apiKey, payload);
      return { url: draft.url, externalId: String(draft.id), note: "Saved as a draft on DEV. Publish it from your dashboard." };
    }
    case "wordpress": {
      if (payload.kind !== "article") break;
      const draft = await wordpressDraft(secrets<WordPressSecrets>(), payload);
      return { url: draft.url, externalId: String(draft.id), note: "Saved as a draft on your WordPress site. Publish it from there." };
    }
    case "outlook": {
      if (payload.kind !== "email") break;
      if (!payload.to) throw new Error("Add who this email goes to first, then approve it again.");
      await outlookSend(await freshToken(db, connection, "outlook", secrets<OutlookSecrets>()), payload);
      return { url: "https://outlook.office.com/mail/sentitems", note: `Sent to ${payload.to}.` };
    }
    case "mailchimp": {
      if (payload.kind !== "newsletter") break;
      const draft = await mailchimpDraft(secrets<MailchimpSecrets>(), payload, payload.subject);
      return { url: draft.url, externalId: draft.id, note: "Created as a campaign draft in Mailchimp. Send or schedule it there." };
    }
    case "resend": {
      if (payload.kind !== "email") break;
      const sent = await resendSend(secrets<ResendSecrets>(), payload);
      return { externalId: sent.id, note: `Sent to ${payload.to}.` };
    }
    case "gmail":
    case "google_calendar": {
      const token = await googleToken(db, connection, secrets<GoogleSecrets>());
      if (payload.kind === "email") {
        const raw = buildRawEmail(payload);
        if (payload.to) {
          const sent = await gmailSend(token, raw);
          return { externalId: sent.id, url: `https://mail.google.com/mail/u/0/#sent/${sent.id}`, note: `Sent to ${payload.to}.` };
        }
        const draft = await gmailDraft(token, raw);
        return { externalId: draft.id, url: "https://mail.google.com/mail/u/0/#drafts", note: "No recipient yet, so it was saved as a Gmail draft." };
      }
      if (payload.kind === "event") {
        const event = await calendarInsert(token, payload, workspace.timezone);
        return { externalId: event.id, url: event.htmlLink, note: "Added to Google Calendar." };
      }
      break;
    }
    default:
      break;
  }
  throw new Error(`${meta.name} cannot handle a ${payload.kind}.`);
}

export async function googleToken(db: Db, connection: Connection, secrets: GoogleSecrets): Promise<string> {
  const fresh = await refreshIfNeeded(secrets);
  if (!fresh) return secrets.accessToken;
  await db.update(connections).set({ secrets: encryptJson(fresh) }).where(eq(connections.id, connection.id));
  return fresh.accessToken;
}

/**
 * Sends a copy of an executed action to the workspace's automation webhook
 * (Zapier, Make or n8n). Failures are reported but never block the action.
 */
export async function forwardToAutomation(
  db: Db,
  workspace: Workspace,
  action: Action,
  result: ActionResult,
  extra: { launchName: string },
): Promise<string | null> {
  const connection = await getConnection(db, workspace.id, "automation");
  const s = readSecrets<{ url: string }>(connection);
  if (!s?.url) return null;
  try {
    await requestJson("Automation webhook", s.url, {
      body: {
        event: "item.sent",
        workspace: workspace.name,
        launch: extra.launchName,
        tool: action.integrationId,
        kind: action.kind,
        scheduledFor: action.scheduledFor.toISOString(),
        payload: action.payload,
        result,
      },
    });
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export function connectionUsable(id: IntegrationId, connection: Connection | undefined): boolean {
  return CATALOG[id].connect.type === "handoff" || Boolean(connection?.connectedAt) || isDemoMode();
}

const SOCIAL_TOOLS = new Set<IntegrationId>(["facebook", "instagram", "threads", "tiktok", "youtube", "pinterest"]);

/**
 * Posts one approved item with the customer's own signed in account. Returns null
 * when the item has nothing this platform can post, such as a clip with no video,
 * so it falls back to the one tap handoff.
 */
export async function postSocial(db: Db, action: Action, connection: Connection): Promise<ActionResult | null> {
  const payload = action.payload;
  const picture = action.assets.find((a) => a.type === "image");
  const imageUrl = picture ? publicMediaUrl(picture.id) : undefined;
  const videoUrl = payload.kind === "clip" ? payload.videoUrl : undefined;
  const missing = (what: string): ActionResult => ({
    ...handoff(action.integrationId, payload),
    note: `${what} ${handoff(action.integrationId, payload).note ?? ""}`.trim(),
  });

  switch (action.integrationId) {
    case "facebook": {
      if (payload.kind !== "post") return null;
      const s = readSecrets<FacebookSecrets>(connection);
      if (!s?.pageToken) return null;
      const post = await facebookPost(s, payload.text, imageUrl);
      return { externalId: post.id, url: post.url, note: `Posted to ${s.pageName} on Facebook${imageUrl ? " with your image" : ""}.` };
    }
    case "instagram": {
      const s = readSecrets<InstagramSecrets>(connection);
      if (!s?.accessToken) return null;
      const caption = payload.kind === "post" ? payload.text : payload.kind === "clip" ? payload.caption : "";
      if (payload.kind === "clip" && !videoUrl) return missing("Add a video link to this clip to post the reel automatically.");
      if (payload.kind === "post" && !imageUrl) return missing("Instagram posts need an image. Send one from Post images to post automatically.");
      if (payload.kind !== "clip" && payload.kind !== "post") return null;
      const token = await freshToken(db, connection, "instagram", s);
      const post = await instagramPublish(s, token, caption, payload.kind === "clip" ? { videoUrl } : { imageUrl });
      return { externalId: post.id, url: post.url, note: `Posted to Instagram${s.username ? ` as @${s.username}` : ""}.` };
    }
    case "threads": {
      if (payload.kind !== "post") return null;
      const s = readSecrets<ThreadsSecrets>(connection);
      if (!s?.accessToken) return null;
      const token = await freshToken(db, connection, "threads", s);
      const post = await threadsPost(s, token, payload.text, imageUrl);
      return { externalId: post.id, url: post.url, note: `Posted to Threads${imageUrl ? " with your image" : ""}.` };
    }
    case "tiktok": {
      if (payload.kind !== "clip") return null;
      if (!videoUrl) return missing("Add a video link to this clip to upload it automatically.");
      const s = readSecrets<TikTokSecrets>(connection);
      if (!s?.accessToken) return null;
      const token = await freshToken(db, connection, "tiktok", s);
      const video = await downloadVideo(videoUrl);
      const sent = await tiktokPublish(token, payload.caption || payload.hook, payload.tiktok, video);
      return {
        externalId: sent.publishId,
        url: sent.url,
        note: `${sent.live ? "Posted to TikTok" : "Sent to TikTok. It can take a few minutes to show on your profile"}${sent.privacy === "SELF_ONLY" ? ", visible only to you" : ""}.`,
      };
    }
    case "youtube": {
      if (payload.kind !== "clip") return null;
      if (!videoUrl) return missing("Add a video link to this clip to upload it automatically.");
      const s = readSecrets<YouTubeSecrets>(connection);
      if (!s?.accessToken) return null;
      const token = await freshToken(db, connection, "youtube", s);
      const video = await downloadVideo(videoUrl);
      const privacy = payload.youtube?.privacy ?? "public";
      const post = await youtubeUpload(
        token,
        { title: youtubeTitle(payload), description: payload.caption, privacy, madeForKids: Boolean(payload.youtube?.madeForKids) },
        video,
      );
      return { externalId: post.id, url: post.url, note: `Uploaded to YouTube${privacy === "public" ? "" : ` as ${privacy === "private" ? "a private" : "an unlisted"} video`}.` };
    }
    case "pinterest": {
      if (payload.kind !== "post") return null;
      if (!picture || !imageUrl) return missing("Pins need an image. Send one from Post images to pin automatically.");
      const s = readSecrets<PinterestSecrets>(connection);
      if (!s?.accessToken) return null;
      const token = await freshToken(db, connection, "pinterest", usablePinterest(s));
      const file = await mediaFile(db, action.workspaceId, picture.id);
      const pin = await pinterestPin(token, s.boardId, payload.text, { url: imageUrl, alt: file?.description ?? "" });
      return {
        externalId: pin.id,
        url: pin.url,
        note: `Pinned to ${s.boardName}.${pinterestApproved() ? "" : " Only you can see it until Pinterest approves Ignita."}`,
      };
    }
    default:
      return null;
  }
}
