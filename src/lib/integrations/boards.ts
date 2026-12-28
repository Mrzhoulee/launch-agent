import type { Launch } from "../db/schema";
import { formatDay, zonedToInstant } from "../time";
import type { ChecklistItem } from "../types";
import { requestJson, ToolError } from "./http";

/** Task boards that take the launch checklist: Trello, Asana and ClickUp. */

export const BOARD_TOOLS = ["trello", "asana", "clickup"] as const;
export type BoardTool = (typeof BOARD_TOOLS)[number];

export type TrelloSecrets = { apiKey: string; token: string; board: string; list?: string; listId: string };
export type AsanaSecrets = { token: string; project: string };
export type ClickUpSecrets = { token: string; list: string };

type Launched = Pick<Launch, "name" | "launchDate">;
type Card = { title: string; notes: string; due: string };
type Sent = { created: number; total: number; url: string | null; problem: string | null };

/** Makes one card per open item. Stops at the first problem and says how far it got, so nothing is lost or silent. */
async function sendAll(launch: Launched, items: ChecklistItem[], make: (card: Card) => Promise<string | null>): Promise<Sent> {
  const sent: Sent = { created: 0, total: items.length, url: null, problem: null };
  for (const item of items) {
    try {
      const url = await make({
        title: `${launch.name}: ${item.label}`,
        notes: [item.why, `Part of the ${launch.name} plan in Ignita, launching ${formatDay(launch.launchDate)}.`].filter(Boolean).join("\n\n"),
        due: item.due ?? launch.launchDate,
      });
      sent.created++;
      sent.url ??= url;
    } catch (err) {
      if (sent.created === 0) throw err;
      sent.problem = err instanceof Error ? err.message : String(err);
      break;
    }
  }
  return sent;
}

// Trello

/** The board's short id, from a link like https://trello.com/b/AbCd1234/launch. */
export function trelloBoardId(link: string): string | null {
  return link.match(/^https:\/\/trello\.com\/b\/([A-Za-z0-9]{8,24})(?:[/?#]|$)/)?.[1] ?? null;
}

// The key and token go in a header, so they never end up in a logged address.
const trelloAuth = (s: Pick<TrelloSecrets, "apiKey" | "token">) => ({
  authorization: `OAuth oauth_consumer_key="${s.apiKey}", oauth_token="${s.token}"`,
});

/** Finds the list new cards go on: the named one, or the first on the board. */
export async function trelloList(s: Omit<TrelloSecrets, "listId">): Promise<{ id: string; name: string }> {
  const lists = await requestJson<Array<{ id: string; name: string }>>("Trello", `https://api.trello.com/1/boards/${s.board}/lists?filter=open&fields=name`, {
    headers: trelloAuth(s),
  });
  const wanted = s.list?.trim().toLowerCase();
  const list = wanted ? lists.find((l) => l.name.trim().toLowerCase() === wanted) : lists[0];
  if (!list) throw new ToolError(wanted ? `No list called ${s.list} on that board.` : "Add a list to that Trello board first.");
  return list;
}

export function trelloCards(s: TrelloSecrets, launch: Launched, items: ChecklistItem[], timezone: string): Promise<Sent> {
  return sendAll(launch, items, async (c) => {
    const card = await requestJson<{ shortUrl?: string; url?: string }>("Trello", "https://api.trello.com/1/cards", {
      headers: trelloAuth(s),
      body: { idList: s.listId, name: c.title, desc: c.notes, due: zonedToInstant(c.due, "17:00", timezone).toISOString(), pos: "bottom" },
    });
    return card.shortUrl ?? card.url ?? null;
  });
}

// Asana

/** The project's id, from its link or the number itself. */
export function asanaProjectId(link: string): string | null {
  const t = link.trim();
  if (/^\d{6,}$/.test(t)) return t;
  if (!/^https:\/\/app\.asana\.com\//.test(t)) return null;
  return t.match(/\/project\/(\d+)/)?.[1] ?? t.match(/asana\.com\/0\/(?:projects\/)?(\d{2,})/)?.[1] ?? null;
}

export async function asanaProject(s: AsanaSecrets): Promise<string> {
  const res = await requestJson<{ data?: { name?: string } }>("Asana", `https://app.asana.com/api/1.0/projects/${s.project}?opt_fields=name`, {
    headers: { authorization: `Bearer ${s.token}` },
  });
  return res.data?.name ?? "Project";
}

export function asanaTasks(s: AsanaSecrets, launch: Launched, items: ChecklistItem[]): Promise<Sent> {
  return sendAll(launch, items, async (c) => {
    const res = await requestJson<{ data?: { permalink_url?: string } }>("Asana", "https://app.asana.com/api/1.0/tasks?opt_fields=permalink_url", {
      headers: { authorization: `Bearer ${s.token}` },
      body: { data: { name: c.title, notes: c.notes, due_on: c.due, projects: [s.project] } },
    });
    return res.data?.permalink_url ?? null;
  });
}

// ClickUp

/** The list's id, from its link or the number itself. */
export function clickupListId(link: string): string | null {
  const t = link.trim();
  if (/^\d{6,}$/.test(t)) return t;
  if (!/^https:\/\/([a-z0-9-]+\.)?clickup\.com\//.test(t)) return null;
  return t.match(/\/li\/(\d+)/)?.[1] ?? t.match(/\/l\/(?:[a-z]\/)?6-(\d+)-/)?.[1] ?? null;
}

export async function clickupList(s: ClickUpSecrets): Promise<string> {
  const res = await requestJson<{ name?: string }>("ClickUp", `https://api.clickup.com/api/v2/list/${s.list}`, { headers: { authorization: s.token } });
  return res.name ?? "List";
}

export function clickupTasks(s: ClickUpSecrets, launch: Launched, items: ChecklistItem[], timezone: string): Promise<Sent> {
  return sendAll(launch, items, async (c) => {
    const res = await requestJson<{ url?: string }>("ClickUp", `https://api.clickup.com/api/v2/list/${s.list}/task`, {
      headers: { authorization: s.token },
      body: { name: c.title, description: c.notes, due_date: zonedToInstant(c.due, "12:00", timezone).getTime(), due_date_time: false },
    });
    return res.url ?? null;
  });
}
