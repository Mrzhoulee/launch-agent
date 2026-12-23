import type { SlackMessage } from "../slack/message";
import { requestJson } from "./http";

/** Team chat and community tools. All of these post plain text. */

/** teamId is the Slack workspace, kept when someone signed in with Slack. A pasted link has none, and its buttons would not reach Ignita. */
export type SlackSecrets = { url: string; teamId?: string };

export async function postSlack(url: string, message: string | SlackMessage): Promise<void> {
  await requestJson("Slack", url, { body: typeof message === "string" ? { text: message } : message });
}

export async function postDiscord(url: string, text: string): Promise<void> {
  await requestJson("Discord", url, { body: { content: text.slice(0, 2000) } });
}

/** Teams Workflows webhooks take an Adaptive Card. */
export async function postTeams(url: string, text: string): Promise<void> {
  await requestJson("Microsoft Teams", url, {
    body: {
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          contentUrl: null,
          content: {
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            type: "AdaptiveCard",
            version: "1.4",
            body: [{ type: "TextBlock", text, wrap: true }],
          },
        },
      ],
    },
  });
}

/** Telegram wants the token as is in the path, colon included: /bot123:ABC/method. */
function botPath(botToken: string): string {
  return encodeURIComponent(botToken).replace(/%3A/gi, ":");
}

export async function postTelegram(botToken: string, chatId: string, text: string): Promise<{ messageId?: number }> {
  const res = await requestJson<{ ok: boolean; result?: { message_id: number }; description?: string }>(
    "Telegram",
    `https://api.telegram.org/bot${botPath(botToken)}/sendMessage`,
    { body: { chat_id: chatId, text: text.slice(0, 4096) } },
  );
  return { messageId: res.result?.message_id };
}

export type TelegramUpdate = {
  update_id: number;
  message?: {
    message_id: number;
    date: number;
    text?: string;
    chat: { id: number; type: string; title?: string };
    from?: { id: number; is_bot: boolean; first_name?: string; last_name?: string; username?: string };
  };
};

/** Messages people sent to your bot since the last check. Telegram keeps them for 24 hours. */
export async function telegramUpdates(botToken: string, offset: number | null): Promise<TelegramUpdate[]> {
  const params = new URLSearchParams({ timeout: "0", limit: "50", allowed_updates: JSON.stringify(["message"]) });
  if (offset !== null) params.set("offset", String(offset));
  const res = await requestJson<{ ok: boolean; result?: TelegramUpdate[]; description?: string }>(
    "Telegram",
    `https://api.telegram.org/bot${botPath(botToken)}/getUpdates?${params}`,
  );
  return res.result ?? [];
}

export async function telegramReply(botToken: string, chatId: number, messageId: number, text: string): Promise<void> {
  await requestJson("Telegram", `https://api.telegram.org/bot${botPath(botToken)}/sendMessage`, {
    body: { chat_id: chatId, text: text.slice(0, 4096), reply_parameters: { message_id: messageId, allow_sending_without_reply: true } },
  });
}
