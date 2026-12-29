import { createHash, randomBytes } from "node:crypto";
import { appUrl } from "../config";
import { requestJson, ToolError } from "./http";

/**
 * Canva Connect: OAuth with PKCE, then designs people open and edit. A design is imported from a file
 * Ignita writes, so it arrives with its words, colors and photo in place, and exported again as the
 * picture that goes out with the post. Docs: https://www.canva.dev/docs/connect/
 */

export type CanvaSecrets = { accessToken: string; refreshToken: string; expiresAt: number };

/** Each one also has to be ticked on the integration in the Canva Developer Portal. */
export const CANVA_SCOPES = ["design:content:write", "design:content:read", "design:meta:read", "asset:write", "asset:read"];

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
    scope: CANVA_SCOPES.join(" "),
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

const API = "https://api.canva.com/rest/v1";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

type Job = { id: string; status: "in_progress" | "success" | "failed"; error?: { code?: string; message?: string } };
type ImportJob = Job & { result?: { designs?: { id: string; urls?: { edit_url?: string } }[] } };
type ExportJob = Job & { urls?: string[] };

/** Where a running Canva job stands. */
export type CanvaStep<T> = { state: "working"; job: string } | { state: "done"; value: T };

function step<J extends Job, T>(job: J | undefined, what: string, read: (job: J) => T | null): CanvaStep<T> {
  if (!job?.id) throw new ToolError(`Canva did not say how the ${what} is going. Try again.`, 422);
  if (job.status === "in_progress") return { state: "working", job: job.id };
  if (job.status === "failed") {
    // Busy is worth another try later. Anything else fails the same way again.
    const busy = /throttled|internal_error/.test(job.error?.code ?? "");
    throw new ToolError(busy ? "Canva is busy right now. Try again in a few minutes." : `Canva could not finish the ${what}. ${job.error?.message ?? ""}`.trim(), busy ? 429 : 422);
  }
  const value = read(job);
  if (value === null) throw new ToolError(`Canva finished the ${what} without a link to it.`, 422);
  return { state: "done", value };
}

export type CanvaDesign = { id: string; editUrl: string };

const readImport = (res: { job?: ImportJob } | undefined) =>
  step(res?.job, "design", (job): CanvaDesign | null => {
    const made = job.result?.designs?.[0];
    return made?.id && made.urls?.edit_url ? { id: made.id, editUrl: made.urls.edit_url } : null;
  });

/** Sends a PowerPoint file to Canva, which turns it into a design in the person's account. */
export async function importToCanva(accessToken: string, title: string, file: Buffer): Promise<CanvaStep<CanvaDesign>> {
  const meta = { title_base64: Buffer.from([...title].slice(0, 50).join(""), "utf8").toString("base64"), mime_type: PPTX };
  return readImport(
    await requestJson<{ job?: ImportJob }>("Canva", `${API}/imports`, {
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/octet-stream", "import-metadata": JSON.stringify(meta) },
      bytes: file,
    }),
  );
}

export async function canvaImport(accessToken: string, job: string): Promise<CanvaStep<CanvaDesign>> {
  return readImport(await requestJson<{ job?: ImportJob }>("Canva", `${API}/imports/${encodeURIComponent(job)}`, { headers: { authorization: `Bearer ${accessToken}` } }));
}

const readExport = (res: { job?: ExportJob } | undefined) => step(res?.job, "picture", (job) => job.urls?.[0] ?? null);

/** Asks Canva for the first page of a design as a JPEG, the one format every social tool takes. */
export async function exportFromCanva(accessToken: string, designId: string): Promise<CanvaStep<string>> {
  return readExport(
    await requestJson<{ job?: ExportJob }>("Canva", `${API}/exports`, {
      headers: { authorization: `Bearer ${accessToken}` },
      body: { design_id: designId, format: { type: "jpg", quality: 88, pages: [1] } },
    }),
  );
}

export async function canvaExport(accessToken: string, job: string): Promise<CanvaStep<string>> {
  return readExport(await requestJson<{ job?: ExportJob }>("Canva", `${API}/exports/${encodeURIComponent(job)}`, { headers: { authorization: `Bearer ${accessToken}` } }));
}
