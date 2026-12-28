import { requestJson, ToolError } from "./http";
import { META_VERSION } from "./meta";

/**
 * Messenger for Facebook Pages: reads what people write to the Page and sends the answer.
 * Docs: https://developers.facebook.com/docs/messenger-platform/conversations
 */

const FB = `https://graph.facebook.com/${META_VERSION}`;

export type MessengerSecrets = { pageId: string; pageToken: string; pageName: string };

/** Facebook only takes a Page's answer this long after the person's last message. */
export const MESSENGER_WINDOW_MS = 24 * 60 * 60_000;

/** A Page message this soon after a person's is Facebook's own instant reply, not someone answering. */
const INSTANT_REPLY_MS = 10_000;

export type MessengerThread = {
  conversationId: string;
  updatedAt: Date;
  /** What the person wrote since the Page last answered, or null when the Page already answered. */
  waiting: { personId: string; personName: string; messageId: string; text: string; at: Date } | null;
};

type RawMessage = { id: string; created_time: string; from?: { id: string; name?: string }; message?: string };
type RawThread = {
  id: string;
  updated_time: string;
  participants?: { data?: Array<{ id: string; name?: string }> };
  messages?: { data?: RawMessage[] };
};

/** Conversations with something new since an instant, newest first. */
export async function messengerThreads(s: MessengerSecrets, since: Date): Promise<MessengerThread[]> {
  const params = new URLSearchParams({
    platform: "messenger",
    fields: "id,updated_time,participants,messages.limit(10){id,created_time,from,message}",
    limit: "20",
  });
  const res = await requestJson<{ data?: RawThread[] }>("Messenger", `${FB}/${s.pageId}/conversations?${params}`, { headers: { authorization: `Bearer ${s.pageToken}` } });
  return (res.data ?? [])
    .filter((t) => new Date(t.updated_time) >= since)
    .map((t) => ({ conversationId: t.id, updatedAt: new Date(t.updated_time), waiting: waitingPart(s.pageId, t) }));
}

function waitingPart(pageId: string, t: RawThread): MessengerThread["waiting"] {
  const oldestFirst = [...(t.messages?.data ?? [])]
    .filter((m) => m.from?.id)
    .sort((a, b) => new Date(a.created_time).getTime() - new Date(b.created_time).getTime());
  let open: RawMessage[] = [];
  for (const m of oldestFirst) {
    if (m.from!.id !== pageId) {
      open.push(m);
      continue;
    }
    const last = open.at(-1);
    const instant = last && new Date(m.created_time).getTime() - new Date(last.created_time).getTime() <= INSTANT_REPLY_MS;
    if (!instant) open = [];
  }
  const newest = open.at(-1);
  if (!newest) return null;
  const personId = newest.from!.id;
  return {
    personId,
    personName: newest.from!.name ?? t.participants?.data?.find((p) => p.id === personId)?.name ?? "",
    messageId: newest.id,
    text: open
      .map((m) => m.message?.trim())
      .filter(Boolean)
      .join("\n"),
    at: new Date(newest.created_time),
  };
}

/** Answers a person who wrote to the Page in the last 24 hours. */
export async function messengerReply(s: MessengerSecrets, personId: string, text: string): Promise<string> {
  const res = await requestJson<{ message_id?: string }>("Messenger", `${FB}/${s.pageId}/messages`, {
    headers: { authorization: `Bearer ${s.pageToken}` },
    body: { recipient: { id: personId }, messaging_type: "RESPONSE", message: { text } },
  });
  if (!res?.message_id) throw new ToolError("Messenger did not confirm the reply.");
  return res.message_id;
}
