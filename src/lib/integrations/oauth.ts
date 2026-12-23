import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { appUrl } from "../config";
import { encryptJson } from "../crypto";
import type { Db } from "../db";
import { connections, type Connection } from "../db/schema";
import { requestJson, ToolError } from "./http";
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
  /** Where the owner creates the app, shown on the Tools page. */
  setup: string;
};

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
  const params = new URLSearchParams({ client_id: c.id, redirect_uri: signInRedirectUri(tool), response_type: "code", state, ...p.extra });
  if (p.scopes.length) params.set("scope", p.scopes.join(p.scopeSeparator ?? " "));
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
  }
}

/**
 * Returns a working access token for a signed in tool, refreshing it first when
 * it is about to expire. Refreshed tokens are saved, since X and Linear rotate them.
 */
export async function freshToken<T extends SignedInTokens>(db: Db, connection: Connection, tool: "linear" | "linkedin" | "x", secrets: T): Promise<string> {
  if (!secrets.expiresAt || secrets.expiresAt - 120_000 > Date.now()) return secrets.accessToken;
  const name = PROVIDERS[tool].name;
  const c = client(tool);
  if (!secrets.refreshToken || !c) throw new ToolError(`Your ${name} sign in expired. Sign in to ${name} again on the Tools page.`);

  const r =
    tool === "x"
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

export async function linkedinPost(token: string, personUrn: string, text: string): Promise<{ urn: string; url: string }> {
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
