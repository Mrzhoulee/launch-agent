import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { appUrl } from "../config";
import { encryptJson } from "../crypto";
import type { Db } from "../db";
import { connections, type Connection } from "../db/schema";
import { hostAllowed, requestJson, ToolError } from "./http";
import type { FacebookSecrets, InstagramSecrets, ThreadsSecrets, TikTokSecrets, YouTubeSecrets } from "./social";
import type { MessengerSecrets } from "./messenger";
import { META_VERSION } from "./meta";
import type { OutlookSecrets } from "./outlook";
import { pinterestApi, pinterestApproved, pinterestBoards, pinterestTestBoard, type PinterestSecrets } from "./pinterest";
import { isEnabled, SIGN_IN_TOOLS, type SignInTool } from "./catalog";

/**
 * Connecting a tool by signing in on the tool's own website (OAuth), as the
 * second way next to pasting a key. Each tool needs its own app on that site:
 * set <PREFIX>_CLIENT_ID and <PREFIX>_CLIENT_SECRET and register the redirect URL.
 */

type Provider = {
  name: string;
  env: string;
  authorize: string;
  scopes: string[];
  scopeSeparator?: string;
  pkce?: boolean;
  extra?: Record<string, string>;
  /** The name the sign in page uses for the app id. TikTok calls it client_key. */
  clientParam?: string;
  /** Holds the id of a Facebook Login for Business configuration, which replaces the scope list when it is set. */
  configEnv?: string;
  /** Where the owner creates the app, shown on the Tools page. */
  setup: string;
};

const OUTLOOK_SCOPES = ["offline_access", "User.Read", "Mail.Read", "Mail.Send"];
const OUTLOOK_TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

const PROVIDERS: Record<SignInTool, Provider> = {
  slack: {
    name: "Slack",
    env: "SLACK",
    authorize: "https://slack.com/oauth/v2/authorize",
    scopes: ["incoming-webhook"],
    scopeSeparator: ",",
    setup: "Create an app at api.slack.com/apps and add the redirect URL under OAuth & Permissions.",
  },
  discord: {
    name: "Discord",
    env: "DISCORD",
    authorize: "https://discord.com/oauth2/authorize",
    scopes: ["webhook.incoming"],
    setup: "Create an application at discord.com/developers/applications and add the redirect URL under OAuth2.",
  },
  notion: {
    name: "Notion",
    env: "NOTION",
    authorize: "https://api.notion.com/v1/oauth/authorize",
    scopes: [],
    extra: { owner: "user" },
    setup: "Create a public integration at notion.so/profile/integrations and add the redirect URL.",
  },
  linear: {
    name: "Linear",
    env: "LINEAR",
    authorize: "https://linear.app/oauth/authorize",
    scopes: ["read", "write"],
    scopeSeparator: ",",
    pkce: true,
    setup: "Create an OAuth application in Linear under Settings, API, and add the redirect URL.",
  },
  mailchimp: {
    name: "Mailchimp",
    env: "MAILCHIMP",
    authorize: "https://login.mailchimp.com/oauth2/authorize",
    scopes: [],
    setup: "Register an app in Mailchimp under Account, Extras, Registered apps, with the redirect URL.",
  },
  linkedin: {
    name: "LinkedIn",
    env: "LINKEDIN",
    authorize: "https://www.linkedin.com/oauth/v2/authorization",
    scopes: ["openid", "profile", "w_member_social"],
    setup: "Create an app at linkedin.com/developers/apps, add the products Sign In with LinkedIn using OpenID Connect and Share on LinkedIn, and add the redirect URL.",
  },
  x: {
    name: "X",
    env: "X",
    authorize: "https://x.com/i/oauth2/authorize",
    scopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
    pkce: true,
    setup: "Create an app at developer.x.com with OAuth 2.0 as a Web App with Read and write access, add the redirect URL, and add credits for posting.",
  },
  facebook: {
    name: "Facebook",
    env: "FACEBOOK",
    authorize: `https://www.facebook.com/${META_VERSION}/dialog/oauth`,
    scopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
    scopeSeparator: ",",
    configEnv: "FACEBOOK_CONFIG_ID",
    setup: "Create an app at developers.facebook.com with the use case Manage everything on your Page, and add pages_manage_posts and pages_read_engagement inside that use case. Add Facebook Login for Business, add the redirect URL under Valid OAuth Redirect URIs, and request pages_show_list, pages_manage_posts and pages_read_engagement in App Review. Use the App ID and App secret. If you make a login configuration with those permissions, put its ID in FACEBOOK_CONFIG_ID.",
  },
  instagram: {
    name: "Instagram",
    env: "INSTAGRAM",
    authorize: "https://www.instagram.com/oauth/authorize",
    scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    scopeSeparator: ",",
    extra: { enable_fb_login: "0", force_authentication: "1" },
    setup: "In the same Meta app, add the Instagram product, choose API setup with Instagram login, add the redirect URL under Business login settings, and request instagram_business_basic and instagram_business_content_publish in App Review. Use the Instagram app ID and Instagram app secret.",
  },
  threads: {
    name: "Threads",
    env: "THREADS",
    authorize: "https://threads.net/oauth/authorize",
    scopes: ["threads_basic", "threads_content_publish"],
    scopeSeparator: ",",
    setup: "Create an app at developers.facebook.com with the Access the Threads API use case, add the redirect URL under Threads settings, and request threads_basic and threads_content_publish in App Review. Use the Threads app ID and Threads app secret.",
  },
  tiktok: {
    name: "TikTok",
    env: "TIKTOK",
    authorize: "https://www.tiktok.com/v2/auth/authorize/",
    scopes: ["user.info.basic", "video.publish"],
    scopeSeparator: ",",
    clientParam: "client_key",
    setup: "Create an app at developers.tiktok.com, add Login Kit and the Content Posting API with Direct Post turned on, add the redirect URL, verify ignita.dev, and submit for audit so posts can be public. Use the Client key as TIKTOK_CLIENT_ID.",
  },
  youtube: {
    name: "YouTube",
    env: "GOOGLE",
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    scopes: ["https://www.googleapis.com/auth/youtube.upload"],
    // Only uploading. Without include_granted_scopes the token never carries Gmail or Calendar access too.
    extra: { access_type: "offline", prompt: "consent" },
    setup: "Uses the same Google OAuth client as Gmail. Enable the YouTube Data API v3 in Google Cloud, add the youtube.upload scope to the consent screen and verification, and add the redirect URL to the OAuth client.",
  },
  pinterest: {
    name: "Pinterest",
    env: "PINTEREST",
    authorize: "https://www.pinterest.com/oauth/",
    scopes: ["boards:read", "pins:read", "pins:write", "boards:write"],
    scopeSeparator: ",",
    setup: "Create an app at developers.pinterest.com with a business account and add the redirect URL. Pins go to Pinterest's sandbox, where only their maker sees them, until you upgrade to Standard access with a short demo video, then set PINTEREST_APPROVED=true and sign in again. Use the App ID and App secret key.",
  },
  messenger: {
    name: "Messenger",
    // The same Meta app as Facebook Pages, with its own permissions.
    env: "FACEBOOK",
    authorize: `https://www.facebook.com/${META_VERSION}/dialog/oauth`,
    scopes: ["pages_show_list", "pages_messaging", "pages_manage_metadata", "pages_read_engagement"],
    scopeSeparator: ",",
    configEnv: "MESSENGER_CONFIG_ID",
    setup: "In the same Meta app as Facebook, add the Messenger product, add the redirect URL under Valid OAuth Redirect URIs, and request pages_messaging, pages_manage_metadata, pages_read_engagement and pages_show_list in App Review. If you make a login configuration with those permissions, put its ID in MESSENGER_CONFIG_ID.",
  },
  outlook: {
    name: "Outlook",
    env: "MICROSOFT",
    authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    scopes: OUTLOOK_SCOPES,
    pkce: true,
    extra: { response_mode: "query", prompt: "select_account" },
    setup: "Register an app in Microsoft Entra for accounts in any organization and personal Microsoft accounts, add the redirect URL as a Web platform, and add the delegated Graph permissions User.Read, Mail.Read and Mail.Send. Work accounts at other companies may be blocked until you verify your publisher.",
  },
};

export function isSignInTool(id: string): id is SignInTool {
  return (SIGN_IN_TOOLS as readonly string[]).includes(id) && isEnabled(id as SignInTool);
}

function client(tool: SignInTool): { id: string; secret: string } | null {
  const p = PROVIDERS[tool];
  const id = process.env[`${p.env}_CLIENT_ID`];
  const secret = process.env[`${p.env}_CLIENT_SECRET`];
  return id && secret ? { id, secret } : null;
}

/** True when the server has the app keys to offer Sign in for this tool. */
export function signInReady(tool: SignInTool): boolean {
  return client(tool) !== null;
}

/**
 * Tools that wait for a review before customers sign in. Each of these is set to true once it passes.
 * Meta only lets the app's own team in until then. Pinterest lets people in, but hides every Pin from
 * everyone except its maker, so posting by hand is better for customers until then.
 */
const REVIEW_ENV: Partial<Record<SignInTool, string>> = {
  facebook: "FACEBOOK_APPROVED",
  messenger: "MESSENGER_APPROVED",
  instagram: "INSTAGRAM_APPROVED",
  threads: "THREADS_APPROVED",
  pinterest: "PINTEREST_APPROVED",
};

/** True when any customer can sign in with this tool, not only the owner of this Ignita. */
export function signInOpen(tool: SignInTool): boolean {
  const env = REVIEW_ENV[tool];
  return signInReady(tool) && (!env || (process.env[env] ?? "").toLowerCase() === "true");
}

/** The setting that opens a tool to customers, when its keys are in but it still waits for approval. */
export function waitingForReview(tool: SignInTool): string | null {
  return signInReady(tool) && !signInOpen(tool) ? (REVIEW_ENV[tool] ?? null) : null;
}

/**
 * True when Ignita may search public posts on Threads. The Meta app needs the threads_keyword_search permission first,
 * because a sign in that asks for a permission the app does not have fails.
 */
export function threadsSearchOn(): boolean {
  return (process.env.THREADS_SEARCH ?? "").toLowerCase() === "true";
}

export function signInRedirectUri(tool: SignInTool): string {
  return `${appUrl()}/api/connect/oauth/${tool}/callback`;
}

/** What the owner needs to set up for each tool that is not ready yet. */
export function signInSetup(tool: SignInTool): { name: string; env: string; redirect: string; setup: string } {
  const p = PROVIDERS[tool];
  return { name: p.name, env: `${p.env}_CLIENT_ID and ${p.env}_CLIENT_SECRET`, redirect: signInRedirectUri(tool), setup: p.setup };
}

/** Builds the link to the tool's sign in page, with a fresh state and PKCE verifier. */
export function signInStart(tool: SignInTool): { url: string; state: string; verifier: string } {
  const p = PROVIDERS[tool];
  const c = client(tool);
  if (!c) throw new ToolError(`${p.name} sign in is not set up on the server yet.`);
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const params = new URLSearchParams({ [p.clientParam ?? "client_id"]: c.id, redirect_uri: signInRedirectUri(tool), response_type: "code", state, ...p.extra });
  const config = p.configEnv ? process.env[p.configEnv]?.trim() : undefined;
  if (config) params.set("config_id", config);
  else {
    const scopes = tool === "threads" && threadsSearchOn() ? [...p.scopes, "threads_keyword_search"] : p.scopes;
    if (scopes.length) params.set("scope", scopes.join(p.scopeSeparator ?? " "));
  }
  if (p.pkce) {
    params.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
    params.set("code_challenge_method", "S256");
  }
  return { url: `${p.authorize}?${params.toString()}`, state, verifier };
}

const basic = (c: { id: string; secret: string }) => `Basic ${Buffer.from(`${c.id}:${c.secret}`).toString("base64")}`;
const expiry = (seconds: number | undefined) => (seconds && seconds > 0 ? Date.now() + seconds * 1000 : undefined);
const NOTION_VERSION = "2022-06-28";

/** Tokens for tools whose sign in expires and is refreshed. */
export type SignedInTokens = { accessToken: string; refreshToken?: string; expiresAt?: number };
export type XSecrets = SignedInTokens & { userId: string; username: string };
export type LinkedInSecrets = SignedInTokens & { personUrn: string };

/**
 * Swaps the code from the tool's sign in page for what Ignita stores, the same shape a pasted key gives where one exists.
 * slackId is the person who signed in to Slack, like T1:U1.
 */
export async function signInFinish(tool: SignInTool, code: string, verifier: string): Promise<{ secrets: Record<string, unknown>; label: string; slackId?: string }> {
  const c = client(tool);
  if (!c) throw new ToolError(`${PROVIDERS[tool].name} sign in is not set up on the server yet.`);
  const redirect_uri = signInRedirectUri(tool);

  switch (tool) {
    case "slack": {
      const r = await requestJson<{
        ok: boolean;
        error?: string;
        incoming_webhook?: { url: string; channel?: string };
        team?: { id?: string; name?: string };
        authed_user?: { id?: string };
      }>(
        "Slack",
        "https://slack.com/api/oauth.v2.access",
        { form: { client_id: c.id, client_secret: c.secret, code, redirect_uri } },
      );
      if (!r.ok || !r.incoming_webhook?.url) throw new ToolError(`Slack did not connect${r.error ? `: ${r.error}` : ". Pick a channel when Slack asks."}`);
      const teamId = r.team?.id;
      return {
        secrets: { url: r.incoming_webhook.url, ...(teamId ? { teamId } : {}) },
        label: [r.incoming_webhook.channel, r.team?.name].filter(Boolean).join(" in ") || "Slack channel",
        slackId: teamId && r.authed_user?.id ? `${teamId}:${r.authed_user.id}` : undefined,
      };
    }
    case "discord": {
      const r = await requestJson<{ webhook?: { id: string; token?: string; url?: string; name?: string } }>("Discord", "https://discord.com/api/oauth2/token", {
        form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", code, redirect_uri },
      });
      const w = r.webhook;
      const url = w?.url ?? (w?.token ? `https://discord.com/api/webhooks/${w.id}/${w.token}` : null);
      if (!url) throw new ToolError("Discord did not connect. Pick a server and channel when Discord asks.");
      return { secrets: { url }, label: w?.name ? `Webhook ${w.name}` : "Discord channel" };
    }
    case "notion": {
      const r = await requestJson<{ access_token: string; workspace_name?: string }>("Notion", "https://api.notion.com/v1/oauth/token", {
        headers: { authorization: basic(c), "notion-version": NOTION_VERSION },
        body: { grant_type: "authorization_code", code, redirect_uri },
      });
      const found = await requestJson<{ results: Array<{ id: string }> }>("Notion", "https://api.notion.com/v1/search", {
        headers: { authorization: `Bearer ${r.access_token}`, "notion-version": NOTION_VERSION },
        body: { filter: { property: "object", value: "page" }, page_size: 1 },
      });
      const page = found.results[0];
      if (!page) throw new ToolError("Pick at least one page when Notion asks, so Claude has a place to put the launch plan.");
      return { secrets: { token: r.access_token, parentPage: page.id }, label: r.workspace_name ?? "Notion" };
    }
    case "linear": {
      const r = await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("Linear", "https://api.linear.app/oauth/token", {
        form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", code, redirect_uri, code_verifier: verifier },
      });
      const me = await requestJson<{ data?: { organization?: { name?: string } } }>("Linear", "https://api.linear.app/graphql", {
        headers: { authorization: `Bearer ${r.access_token}` },
        body: { query: "query { organization { name } }" },
      });
      return {
        secrets: { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in) },
        label: me.data?.organization?.name ?? "Linear",
      };
    }
    case "mailchimp": {
      const r = await requestJson<{ access_token: string }>("Mailchimp", "https://login.mailchimp.com/oauth2/token", {
        form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", code, redirect_uri },
      });
      const meta = await requestJson<{ dc: string; accountname?: string; login?: { email?: string } }>("Mailchimp", "https://login.mailchimp.com/oauth2/metadata", {
        headers: { authorization: `OAuth ${r.access_token}` },
      });
      if (!/^[a-z]+\d+$/.test(meta.dc)) throw new ToolError("Mailchimp sent back an account it could not read.");
      const { lists } = await requestJson<{ lists: Array<{ id: string; name: string; campaign_defaults?: { from_name?: string; from_email?: string } }> }>(
        "Mailchimp",
        `https://${meta.dc}.api.mailchimp.com/3.0/lists?count=1`,
        { headers: { authorization: `Bearer ${r.access_token}` } },
      );
      const list = lists[0];
      if (!list) throw new ToolError("Create an audience in Mailchimp first, then connect again.");
      return {
        secrets: {
          accessToken: r.access_token,
          dc: meta.dc,
          audienceId: list.id,
          fromName: list.campaign_defaults?.from_name ?? meta.accountname ?? "",
          replyTo: list.campaign_defaults?.from_email ?? meta.login?.email ?? "",
        },
        label: `${meta.accountname ?? "Mailchimp"}, audience ${list.name}`,
      };
    }
    case "linkedin": {
      const r = await requestJson<{ access_token: string; expires_in?: number; refresh_token?: string }>("LinkedIn", "https://www.linkedin.com/oauth/v2/accessToken", {
        form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", code, redirect_uri },
      });
      const me = await requestJson<{ sub: string; name?: string }>("LinkedIn", "https://api.linkedin.com/v2/userinfo", {
        headers: { authorization: `Bearer ${r.access_token}` },
      });
      const secrets: LinkedInSecrets = { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in), personUrn: `urn:li:person:${me.sub}` };
      return { secrets, label: me.name ?? "LinkedIn" };
    }
    case "x": {
      const r = await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("X", "https://api.x.com/2/oauth2/token", {
        headers: { authorization: basic(c) },
        form: { grant_type: "authorization_code", code, redirect_uri, code_verifier: verifier, client_id: c.id },
      });
      const me = await requestJson<{ data: { id: string; username: string } }>("X", "https://api.x.com/2/users/me", {
        headers: { authorization: `Bearer ${r.access_token}` },
      });
      const secrets: XSecrets = { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in), userId: me.data.id, username: me.data.username };
      return { secrets, label: `@${me.data.username}` };
    }
    case "facebook": {
      const page = await facebookPage(c, code, redirect_uri, ["CREATE_CONTENT"]);
      const secrets: FacebookSecrets = page;
      return { secrets, label: page.pageName };
    }
    case "messenger": {
      const page = await facebookPage(c, code, redirect_uri, ["MESSAGING", "MODERATE"]);
      const secrets: MessengerSecrets = page;
      return { secrets, label: page.pageName };
    }
    case "outlook": {
      const r = await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("Outlook", OUTLOOK_TOKEN_URL, {
        form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", redirect_uri, code, code_verifier: verifier, scope: OUTLOOK_SCOPES.join(" ") },
      });
      if (!r.refresh_token) throw new ToolError("Outlook did not give lasting access. Sign in again and allow access.");
      const me = await requestJson<{ mail?: string | null; userPrincipalName?: string }>("Outlook", "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", {
        headers: { authorization: `Bearer ${r.access_token}` },
      });
      const email = (me.mail || me.userPrincipalName || "").toLowerCase();
      const secrets: OutlookSecrets = { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in), email };
      return { secrets, label: email || "Outlook" };
    }
    case "instagram": {
      const short = await requestJson<{ access_token?: string; user_id?: string | number; data?: Array<{ access_token: string; user_id: string | number }> }>(
        "Instagram",
        "https://api.instagram.com/oauth/access_token",
        { form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", redirect_uri, code } },
      );
      const shortToken = short.access_token ?? short.data?.[0]?.access_token;
      if (!shortToken) throw new ToolError("Instagram did not connect.");
      const long = await requestJson<{ access_token: string; expires_in?: number }>(
        "Instagram",
        `https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: c.secret, access_token: shortToken })}`,
      );
      const me = await requestJson<{ user_id?: string | number; id?: string; username?: string; account_type?: string }>(
        "Instagram",
        `https://graph.instagram.com/${META_VERSION}/me?fields=user_id,username,account_type`,
        { headers: { authorization: `Bearer ${long.access_token}` } },
      );
      const userId = String(me.user_id ?? me.id ?? "");
      if (!userId) throw new ToolError("Instagram did not say which account signed in.");
      const secrets: InstagramSecrets = { accessToken: long.access_token, expiresAt: expiry(long.expires_in), userId, username: me.username ?? "" };
      return { secrets, label: me.username ? `@${me.username}` : "Instagram" };
    }
    case "threads": {
      const short = await requestJson<{ access_token: string; user_id?: string | number }>("Threads", "https://graph.threads.net/oauth/access_token", {
        form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", redirect_uri, code },
      });
      const long = await requestJson<{ access_token: string; expires_in?: number }>(
        "Threads",
        `https://graph.threads.net/access_token?${new URLSearchParams({ grant_type: "th_exchange_token", client_secret: c.secret, access_token: short.access_token })}`,
      );
      const me = await requestJson<{ id: string; username?: string }>("Threads", "https://graph.threads.net/v1.0/me?fields=id,username", {
        headers: { authorization: `Bearer ${long.access_token}` },
      });
      const secrets: ThreadsSecrets = { accessToken: long.access_token, expiresAt: expiry(long.expires_in), userId: me.id, username: me.username ?? "" };
      return { secrets, label: me.username ? `@${me.username}` : "Threads" };
    }
    case "tiktok": {
      const r = await requestJson<{ access_token?: string; refresh_token?: string; expires_in?: number; open_id?: string; error?: string; error_description?: string }>(
        "TikTok",
        "https://open.tiktokapis.com/v2/oauth/token/",
        { form: { client_key: c.id, client_secret: c.secret, grant_type: "authorization_code", redirect_uri, code } },
      );
      if (!r.access_token || !r.open_id) throw new ToolError(`TikTok did not connect. ${r.error_description ?? r.error ?? ""}`.trim());
      let name = "TikTok";
      try {
        const me = await requestJson<{ data?: { user?: { display_name?: string } } }>("TikTok", "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", {
          headers: { authorization: `Bearer ${r.access_token}` },
        });
        name = me.data?.user?.display_name || name;
      } catch {
        // The name is only a label.
      }
      const secrets: TikTokSecrets = { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in), openId: r.open_id, name };
      return { secrets, label: name };
    }
    case "youtube": {
      const r = await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("YouTube", "https://oauth2.googleapis.com/token", {
        form: { client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", redirect_uri, code },
      });
      if (!r.refresh_token) throw new ToolError("YouTube did not give lasting access. Sign in again and allow access.");
      const secrets: YouTubeSecrets = { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in) };
      return { secrets, label: "YouTube channel" };
    }
    case "pinterest": {
      const r = await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("Pinterest", `${pinterestApi()}/oauth/token`, {
        headers: { authorization: basic(c) },
        form: { grant_type: "authorization_code", code, redirect_uri },
      });
      const sandbox = !pinterestApproved();
      const findBoard = async () => (await pinterestBoards(r.access_token))[0] ?? (sandbox ? await pinterestTestBoard(r.access_token) : undefined);
      const board = await findBoard().catch((err: unknown) => {
        // Newer apps get a 403 for boards of accounts Pinterest has not cleared the app for, such as personal ones.
        if (err instanceof ToolError && err.status === 403) throw new SignInProblem("pinterest_blocked", err.message);
        throw err;
      });
      if (!board) throw new SignInProblem("pinterest_no_board", "The account has no public board.");
      const secrets: PinterestSecrets = { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expiry(r.expires_in), boardId: board.id, boardName: board.name, ...(sandbox ? { sandbox } : {}) };
      return { secrets, label: `Board: ${board.name}` };
    }
  }
}

/** Why a sign in could not be used, as a code the Tools page explains in words. */
export class SignInProblem extends ToolError {
  constructor(
    readonly code: "facebook_no_page" | "facebook_page_role" | "pinterest_no_board" | "pinterest_blocked",
    message: string,
  ) {
    super(message);
  }
}

type FacebookPageRow = { id: string; name: string; access_token?: string; tasks?: string[] };

/** Trades the code for a lasting token of the first Page the person picked that allows one of these tasks. */
async function facebookPage(c: { id: string; secret: string }, code: string, redirect_uri: string, tasks: string[]): Promise<{ pageId: string; pageToken: string; pageName: string }> {
  const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  const base = `https://graph.facebook.com/${META_VERSION}`;
  const short = await requestJson<{ access_token: string }>("Facebook", `${base}/oauth/access_token?${q({ client_id: c.id, client_secret: c.secret, redirect_uri, code })}`);
  // A long lived user token gives Page tokens that do not expire.
  const long = await requestJson<{ access_token: string }>(
    "Facebook",
    `${base}/oauth/access_token?${q({ grant_type: "fb_exchange_token", client_id: c.id, client_secret: c.secret, fb_exchange_token: short.access_token })}`,
  );
  const listed = await requestJson<{ data?: FacebookPageRow[] }>(
    "Facebook",
    `${base}/me/accounts?${q({ fields: "id,name,access_token,tasks", limit: "100", access_token: long.access_token })}`,
  );
  let pages = listed.data ?? [];
  // Facebook leaves Pages that belong to a business account out of that list. The token still names the Pages the person picked.
  if (!pages.length) pages = await pickedPages(c, long.access_token);
  const page = pages.find((p) => p.access_token && (!p.tasks || tasks.some((t) => p.tasks!.includes(t))));
  if (page?.access_token) return { pageId: page.id, pageToken: page.access_token, pageName: page.name };
  if (pages.length) throw new SignInProblem("facebook_page_role", `Facebook shared ${pages.length} Page(s), but none with the ${tasks.join(" or ")} task.`);
  throw new SignInProblem("facebook_no_page", "Facebook shared no Page.");
}

/** The Pages named in the token itself, read one by one. */
async function pickedPages(c: { id: string; secret: string }, token: string): Promise<FacebookPageRow[]> {
  const base = `https://graph.facebook.com/${META_VERSION}`;
  const auth = { authorization: `Bearer ${token}` };
  const info = await requestJson<{ data?: { scopes?: string[]; granular_scopes?: Array<{ scope: string; target_ids?: string[] }> } }>(
    "Facebook",
    `${base}/debug_token?${new URLSearchParams({ input_token: token, access_token: `${c.id}|${c.secret}` })}`,
  );
  const granted = (info.data?.granular_scopes ?? []).filter((g) => g.scope.startsWith("pages_"));
  const ids = [...new Set(granted.flatMap((g) => g.target_ids ?? []))].slice(0, 25);
  // Only counts and permission names, so a failed sign in can be explained from the log.
  console.warn("Facebook listed no Pages.", { permissions: info.data?.scopes ?? [], pagesInToken: ids.length });
  const found: FacebookPageRow[] = [];
  for (const id of ids) {
    try {
      found.push(await requestJson<FacebookPageRow>("Facebook", `${base}/${id}?fields=id,name,access_token`, { headers: auth }));
    } catch (err) {
      console.warn("Facebook did not open a picked Page.", err instanceof ToolError ? err.message : "");
    }
  }
  return found;
}

/**
 * Returns a working access token for a signed in tool, refreshing it first when
 * it is about to expire. Refreshed tokens are saved, since X and Linear rotate them.
 */
export async function freshToken<T extends SignedInTokens>(
  db: Db,
  connection: Connection,
  tool: "linear" | "linkedin" | "x" | "tiktok" | "youtube" | "instagram" | "threads" | "pinterest" | "outlook",
  secrets: T,
): Promise<string> {
  if (tool === "instagram" || tool === "threads") return metaFreshToken(db, connection, tool, secrets);
  if (!secrets.expiresAt || secrets.expiresAt - 120_000 > Date.now()) return secrets.accessToken;
  const name = PROVIDERS[tool].name;
  const c = client(tool);
  if (!secrets.refreshToken || !c) throw new ToolError(`Your ${name} sign in expired. Sign in to ${name} again on the Tools page.`);

  const r =
    tool === "tiktok"
      ? await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("TikTok", "https://open.tiktokapis.com/v2/oauth/token/", {
          form: { client_key: c.id, client_secret: c.secret, grant_type: "refresh_token", refresh_token: secrets.refreshToken },
        })
      : tool === "youtube"
      ? await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("YouTube", "https://oauth2.googleapis.com/token", {
          form: { client_id: c.id, client_secret: c.secret, grant_type: "refresh_token", refresh_token: secrets.refreshToken },
        })
      : tool === "outlook"
      ? await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("Outlook", OUTLOOK_TOKEN_URL, {
          form: { client_id: c.id, client_secret: c.secret, grant_type: "refresh_token", refresh_token: secrets.refreshToken, scope: OUTLOOK_SCOPES.join(" ") },
        })
      : tool === "pinterest"
      ? await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("Pinterest", `${pinterestApi()}/oauth/token`, {
          headers: { authorization: basic(c) },
          form: { grant_type: "refresh_token", refresh_token: secrets.refreshToken },
        })
      : tool === "x"
      ? await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>("X", "https://api.x.com/2/oauth2/token", {
          headers: { authorization: basic(c) },
          form: { grant_type: "refresh_token", refresh_token: secrets.refreshToken, client_id: c.id },
        })
      : await requestJson<{ access_token: string; refresh_token?: string; expires_in?: number }>(
          name,
          tool === "linear" ? "https://api.linear.app/oauth/token" : "https://www.linkedin.com/oauth/v2/accessToken",
          { form: { grant_type: "refresh_token", refresh_token: secrets.refreshToken, client_id: c.id, client_secret: c.secret } },
        );

  const next: T = { ...secrets, accessToken: r.access_token, refreshToken: r.refresh_token ?? secrets.refreshToken, expiresAt: expiry(r.expires_in) };
  await db.update(connections).set({ secrets: encryptJson(next) }).where(eq(connections.id, connection.id));
  return next.accessToken;
}

/**
 * Instagram and Threads give 60 day tokens with no refresh token. They are
 * renewed in the last week, and a token that still works is kept if renewal fails.
 */
async function metaFreshToken<T extends SignedInTokens>(db: Db, connection: Connection, tool: "instagram" | "threads", secrets: T): Promise<string> {
  const name = PROVIDERS[tool].name;
  const now = Date.now();
  if (!secrets.expiresAt || secrets.expiresAt - 7 * 86_400_000 > now) return secrets.accessToken;
  const url =
    tool === "instagram"
      ? `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: secrets.accessToken })}`
      : `https://graph.threads.net/refresh_access_token?${new URLSearchParams({ grant_type: "th_refresh_token", access_token: secrets.accessToken })}`;
  try {
    const r = await requestJson<{ access_token: string; expires_in?: number }>(name, url);
    const next: T = { ...secrets, accessToken: r.access_token, expiresAt: expiry(r.expires_in) };
    await db.update(connections).set({ secrets: encryptJson(next) }).where(eq(connections.id, connection.id));
    return next.accessToken;
  } catch (err) {
    if (secrets.expiresAt > now + 60_000) return secrets.accessToken;
    throw err instanceof ToolError ? new ToolError(`Your ${name} sign in expired. Sign in to ${name} again on the Tools page.`) : err;
  }
}

/**
 * Takes back Ignita's access when someone disconnects TikTok or YouTube, as both ask apps to do.
 * Never throws: the stored tokens are deleted either way.
 */
export async function revokeSignIn(tool: "tiktok" | "youtube", secrets: SignedInTokens): Promise<void> {
  const c = client(tool);
  try {
    if (tool === "tiktok") {
      if (!c) return;
      await requestJson("TikTok", "https://open.tiktokapis.com/v2/oauth/revoke/", { form: { client_key: c.id, client_secret: c.secret, token: secrets.accessToken } });
    } else {
      await requestJson("YouTube", "https://oauth2.googleapis.com/revoke", { form: { token: secrets.refreshToken ?? secrets.accessToken } });
    }
  } catch (err) {
    console.error(`${tool} access could not be taken back`, err instanceof Error ? err.message : err);
  }
}

// Posting for X and LinkedIn when they are signed in directly.

export async function xPost(token: string, text: string): Promise<{ id: string }> {
  const r = await requestJson<{ data?: { id: string } }>("X", "https://api.x.com/2/tweets", { headers: { authorization: `Bearer ${token}` }, body: { text } });
  if (!r.data?.id) throw new ToolError("X did not return the new post.");
  return { id: r.data.id };
}

/** LinkedIn posts use the version of its API given by LINKEDIN_API_VERSION, as YYYYMM. */
function linkedinVersion(): string {
  const v = process.env.LINKEDIN_API_VERSION?.trim();
  return v && /^\d{6}$/.test(v) ? v : "202606";
}

/** LinkedIn reads some characters as formatting in post text, so they are escaped to show as typed. */
export function linkedinText(text: string): string {
  return text.replace(/[\\|{}@[\]()<>#*_~]/g, (ch) => `\\${ch}`);
}

/** Uploads an image to LinkedIn and returns its id for the post. Docs: https://learn.microsoft.com/linkedin/marketing/community-management/shares/images-api */
async function linkedinImage(token: string, personUrn: string, image: LinkedInImage): Promise<string> {
  const headers = { authorization: `Bearer ${token}`, "linkedin-version": linkedinVersion(), "x-restli-protocol-version": "2.0.0" };
  const started = await requestJson<{ value?: { uploadUrl?: string; image?: string } }>("LinkedIn", "https://api.linkedin.com/rest/images?action=initializeUpload", {
    headers,
    body: { initializeUploadRequest: { owner: personUrn } },
  });
  const { uploadUrl, image: id } = started.value ?? {};
  if (!uploadUrl || !id || !hostAllowed(uploadUrl, [".linkedin.com"])) throw new ToolError("LinkedIn did not take the image. Press Try again, or pull the post back and leave the image off.");
  await requestJson("LinkedIn", uploadUrl, { method: "PUT", headers: { authorization: headers.authorization, "content-type": "application/octet-stream" }, bytes: image.bytes });
  return id;
}

export type LinkedInImage = { bytes: Buffer; alt: string };

export async function linkedinPost(token: string, personUrn: string, text: string, image?: LinkedInImage): Promise<{ urn: string; url: string }> {
  const picture = image ? await linkedinImage(token, personUrn, image) : null;
  let res: Response;
  try {
    res = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "linkedin-version": linkedinVersion(),
        "x-restli-protocol-version": "2.0.0",
      },
      body: JSON.stringify({
        author: personUrn,
        commentary: linkedinText(text),
        visibility: "PUBLIC",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(picture ? { content: { media: { id: picture, ...(image?.alt ? { altText: image.alt.slice(0, 1000) } : {}) } } } : {}),
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new ToolError(`LinkedIn could not be reached. ${err instanceof Error ? err.message : ""}`.trim());
  }
  if (!res.ok) {
    const body = await res.text();
    throw new ToolError(`LinkedIn returned ${res.status}. ${body.slice(0, 200)}`.trim());
  }
  const urn = res.headers.get("x-restli-id") ?? "";
  return { urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : "https://www.linkedin.com/feed/" };
}
