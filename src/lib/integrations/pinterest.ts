import { requestJson, ToolError } from "./http";

/**
 * Pins on a board the person picked, with the account they signed in with.
 * Docs: https://developers.pinterest.com/docs/api/v5/pins-create
 */

const API = "https://api.pinterest.com/v5";

export type PinterestSecrets = { accessToken: string; refreshToken?: string; expiresAt?: number; boardId: string; boardName: string };
export type PinterestBoard = { id: string; name: string };

/** Pins are only visible to their maker until Pinterest gives Ignita standard access. */
export function pinterestApproved(): boolean {
  return (process.env.PINTEREST_APPROVED ?? "").toLowerCase() === "true";
}

/** The person's public boards. */
export async function pinterestBoards(token: string): Promise<PinterestBoard[]> {
  const r = await requestJson<{ items?: Array<{ id: string; name: string; privacy?: string }> }>("Pinterest", `${API}/boards?page_size=100`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return (r.items ?? []).filter((b) => !b.privacy || b.privacy === "PUBLIC").map((b) => ({ id: b.id, name: b.name }));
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
  const r = await requestJson<{ id?: string }>("Pinterest", `${API}/pins`, {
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
