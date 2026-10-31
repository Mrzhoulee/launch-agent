import { requestJson } from "./http";

/** Team chat and community tools. All of these post plain text. */

export async function postSlack(url: string, text: string): Promise<void> {
  await requestJson("Slack", url, { body: { text } });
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

export async function postTelegram(botToken: string, chatId: string, text: string): Promise<{ messageId?: number }> {
  const res = await requestJson<{ ok: boolean; result?: { message_id: number }; description?: string }>(
    "Telegram",
    `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
    { body: { chat_id: chatId, text: text.slice(0, 4096) } },
  );
  return { messageId: res.result?.message_id };
}
