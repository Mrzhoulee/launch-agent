/** Small fetch helpers with timeouts and readable errors for tool APIs. */

export class ToolError extends Error {
  constructor(
    message: string,
    /** The HTTP status the tool answered with, when it answered. */
    readonly status?: number,
  ) {
    super(message);
  }
}

export async function requestJson<T>(
  tool: string,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown; form?: Record<string, string>; bytes?: Buffer; redirect?: RequestRedirect } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...init.headers };
  let body: string | Uint8Array<ArrayBuffer> | undefined;
  if (init.bytes) {
    // The caller names the content type.
    body = new Uint8Array(init.bytes);
  } else if (init.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(init.form).toString();
  } else if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.body);
  }

  let res: Response;
  try {
    res = await fetch(url, { method: init.method ?? (body ? "POST" : "GET"), headers, body, redirect: init.redirect, signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    throw new ToolError(`${tool} could not be reached. ${err instanceof Error ? err.message : ""}`.trim());
  }
  const text = await res.text();
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    // Not JSON. Some webhooks answer with plain text.
  }
  if (!res.ok) {
    throw new ToolError(plainError(tool, res.status, describeError(json) ?? text.slice(0, 200)), res.status);
  }
  return json as T;
}

/** The common failures in words a founder can act on. Anything else keeps the tool's own words. */
function plainError(tool: string, status: number, detail: string): string {
  if (status === 402) return `${tool} says your API credits ran out. Add credits in your ${tool} developer account, then press Try again.`;
  if (status === 401) return `${tool} no longer accepts the connection. Reconnect ${tool} in Tools, then press Try again.`;
  if (status === 429) return `${tool} is limiting requests right now. Try again in a few minutes.`;
  return `${tool} returned ${status}. ${detail}`.trim();
}

function describeError(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const firstError = Array.isArray(j.errors) ? (j.errors[0] as Record<string, unknown> | undefined)?.message : undefined;
  const candidates = [j.message, j.error_description, j.detail, j.description, firstError, j.title, (j.error as Record<string, unknown> | undefined)?.message, j.error];
  const found = candidates.find((c) => typeof c === "string" && c.length > 0);
  return typeof found === "string" ? found : null;
}

/** True when a URL is https and its host matches one of the allowed hosts (".example.com" allows subdomains). */
export function hostAllowed(url: string, hosts: string[]): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return hosts.some((h) => (h.startsWith(".") ? host.endsWith(h) || host === h.slice(1) : host === h));
  } catch {
    return false;
  }
}
