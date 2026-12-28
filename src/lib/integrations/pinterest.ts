import { requestJson, ToolError } from "./http";

/**
 * Pins on a board the person picked, with the account they signed in with.
 * Docs: https://developers.pinterest.com/docs/api/v5/pins-create
 */

/** `sandbox` marks a sign in made before Ignita had standard access. Its token and board only work in the sandbox. */
export type PinterestSecrets = { accessToken: string; refreshToken?: string; expiresAt?: number; boardId: string; boardName: string; sandbox?: boolean };
export type PinterestBoard = { id: string; name: string };

/** Pins are only visible to their maker until Pinterest gives Ignita standard access. */
export function pinterestApproved(): boolean {
  return (process.env.PINTEREST_APPROVED ?? "").toLowerCase() === "true";
}

/**
 * Where to send requests. Before standard access Pinterest refuses new Pins on its
 * main API and only takes them in the sandbox, which has its own tokens and boards.
 * Docs: https://developers.pinterest.com/docs/developer-tools/sandbox/
 */
export function pinterestApi(): string {
  return pinterestApproved() ? "https://api.pinterest.com/v5" : "https://api-sandbox.pinterest.com/v5";
}

/** Stops a sign in from one side being used on the other, where Pinterest would refuse it. */
export function usablePinterest(s: PinterestSecrets): PinterestSecrets {
  if (Boolean(s.sandbox) === pinterestApproved()) throw new ToolError("Ignita's access to Pinterest changed. Sign in to Pinterest again on the Tools page.");
  return s;
}

const BOARD_PAGES = 20;

/** The person's public boards. The sandbox can send empty pages before the ones that have boards. */
export async function pinterestBoards(token: string): Promise<PinterestBoard[]> {
  const boards: PinterestBoard[] = [];
  let bookmark: string | null | undefined;
  for (let page = 0; page < BOARD_PAGES; page++) {
    const query = new URLSearchParams({ page_size: "100", ...(bookmark ? { bookmark } : {}) });
    const r = await requestJson<{ items?: Array<{ id: string; name: string; privacy?: string }>; bookmark?: string | null }>("Pinterest", `${pinterestApi()}/boards?${query}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    for (const b of r.items ?? []) if (!b.privacy || b.privacy === "PUBLIC") boards.push({ id: b.id, name: b.name });
    bookmark = r.bookmark;
    if (!bookmark) break;
  }
  return boards;
}

/** A first board for the sandbox, which starts empty even when the account has boards. */
export async function pinterestTestBoard(token: string): Promise<PinterestBoard> {
  const r = await requestJson<{ id?: string; name?: string }>("Pinterest", `${pinterestApi()}/boards`, {
    headers: { authorization: `Bearer ${token}` },
    body: { name: "Ignita test", description: "Test Pins from Ignita.", privacy: "PUBLIC" },
  });
  if (!r?.id) throw new ToolError("Pinterest did not return the new board.");
  return { id: r.id, name: r.name ?? "Ignita test" };
}

const TITLE_MAX = 100;
const TEXT_MAX = 800;

/** Cuts a post into a Pin: the first line is the title when it fits, the link goes on the picture. */
export function pinFrom(text: string): { title?: string; description: string; link?: string } {
  const [first = "", ...rest] = text.trim().split("\n");
  const link = text.match(/https?:\/\/[^\s)]+/)?.[0]?.replace(/[.,!?]+$/, "");
  const title = first.trim();
  const body = rest.join("\n").trim();
  const split = title.length > 0 && title.length <= TITLE_MAX && body.length > 0;
  return { ...(split ? { title } : {}), description: split ? body : text.trim(), ...(link ? { link } : {}) };
}

export async function pinterestPin(token: string, boardId: string, text: string, image: { url: string; alt: string }): Promise<{ id: string; url: string }> {
  const pin = pinFrom(text);
  if (pin.description.length > TEXT_MAX) throw new ToolError(`Pinterest takes up to ${TEXT_MAX} characters. Shorten this one.`);
  const r = await requestJson<{ id?: string }>("Pinterest", `${pinterestApi()}/pins`, {
    headers: { authorization: `Bearer ${token}` },
    body: {
      board_id: boardId,
      ...pin,
      ...(image.alt ? { alt_text: image.alt.slice(0, 500) } : {}),
      media_source: { source_type: "image_url", url: image.url },
    },
  });
  if (!r?.id) throw new ToolError("Pinterest did not return the new Pin.");
  return { id: r.id, url: `https://www.pinterest.com/pin/${r.id}/` };
}
