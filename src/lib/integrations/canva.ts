import { createHash, randomBytes } from "node:crypto";
import { appUrl } from "../config";
import { requestJson, ToolError } from "./http";

/** Canva Connect: OAuth with PKCE, then create designs people open and edit. */

export type CanvaSecrets = { accessToken: string; refreshToken: string; expiresAt: number };

const SCOPES = ["design:content:write", "design:meta:read", "asset:write", "asset:read"];

export function canvaRedirectUri(): string {
  return `${appUrl()}/api/connect/canva/callback`;
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function canvaAuthUrl(state: string, challenge: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.CANVA_CLIENT_ID ?? "",
    redirect_uri: canvaRedirectUri(),
    scope: SCOPES.join(" "),
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  return `https://www.canva.com/api/oauth/authorize?${params}`;
}

function basicAuth(): string {
  return `Basic ${Buffer.from(`${process.env.CANVA_CLIENT_ID}:${process.env.CANVA_CLIENT_SECRET}`).toString("base64")}`;
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number };

async function token(form: Record<string, string>): Promise<CanvaSecrets> {
  const res = await requestJson<TokenResponse>("Canva", "https://api.canva.com/rest/v1/oauth/token", {
    headers: { authorization: basicAuth() },
    form,
  });
  return { accessToken: res.access_token, refreshToken: res.refresh_token, expiresAt: Date.now() + res.expires_in * 1000 };
}

export function exchangeCanvaCode(code: string, verifier: string): Promise<CanvaSecrets> {
  return token({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: canvaRedirectUri() });
}

/** Canva refresh tokens work once, so the caller must store the new pair. */
export async function refreshCanva(secrets: CanvaSecrets): Promise<CanvaSecrets | null> {
  if (secrets.expiresAt - 60_000 > Date.now()) return null;
  return token({ grant_type: "refresh_token", refresh_token: secrets.refreshToken });
}

export async function createCanvaDesign(
  accessToken: string,
  input: { title: string; width: number; height: number },
): Promise<{ id: string; editUrl: string }> {
  const res = await requestJson<{ design?: { id: string; urls?: { edit_url?: string } } }>("Canva", "https://api.canva.com/rest/v1/designs", {
    headers: { authorization: `Bearer ${accessToken}` },
    body: {
      design_type: { type: "custom", width: input.width, height: input.height },
      title: input.title.slice(0, 255) || "Launch design",
    },
  });
  const editUrl = res.design?.urls?.edit_url;
  if (!res.design?.id || !editUrl) throw new ToolError("Canva did not return a design link.");
  return { id: res.design.id, editUrl };
}
