import type { EmailPayload } from "../types";
import { requestJson } from "./http";
import { isEmail } from "./google";
import type { SignedInTokens } from "./oauth";

/** Outlook.com and Microsoft 365 mail through Microsoft Graph. */

const GRAPH = "https://graph.microsoft.com/v1.0";

export type OutlookSecrets = SignedInTokens & { email: string };

export async function outlookSend(token: string, email: Pick<EmailPayload, "to" | "toName" | "subject" | "body">): Promise<void> {
  if (!isEmail(email.to)) throw new Error(`"${email.to}" is not a valid email address.`);
  await requestJson("Outlook", `${GRAPH}/me/sendMail`, {
    headers: { authorization: `Bearer ${token}` },
    body: {
      message: {
        subject: email.subject,
        body: { contentType: "Text", content: email.body },
        toRecipients: [{ emailAddress: { address: email.to.trim(), ...(email.toName ? { name: email.toName } : {}) } }],
      },
    },
  });
}

/** Outlook is asked for plain text. If a mailbox sends HTML anyway, the tags are taken out. */
function plainText(content: string): string {
  if (!/<(html|body|div|p|br)\b/i.test(content)) return content.trim();
  return content
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type OutlookMessage = {
  id: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  body: string;
  receivedAt: Date;
  automated: boolean;
};

type RawMessage = {
  id: string;
  subject?: string;
  receivedDateTime: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  uniqueBody?: { content?: string };
  bodyPreview?: string;
  internetMessageHeaders?: Array<{ name: string; value: string }>;
};

/** Messages that reached the inbox since an instant, newest first. */
export async function outlookInbox(token: string, since: Date, max: number): Promise<OutlookMessage[]> {
  const params = new URLSearchParams({
    $filter: `receivedDateTime ge ${since.toISOString()}`,
    $orderby: "receivedDateTime desc",
    $select: "id,subject,from,receivedDateTime,uniqueBody,bodyPreview,internetMessageHeaders",
    $top: String(max),
  });
  const res = await requestJson<{ value?: RawMessage[] }>("Outlook", `${GRAPH}/me/mailFolders/inbox/messages?${params}`, {
    headers: { authorization: `Bearer ${token}`, prefer: 'outlook.body-content-type="text"' },
  });
  return (res.value ?? []).map((m) => {
    const fromEmail = (m.from?.emailAddress?.address ?? "").toLowerCase();
    const headers = new Map((m.internetMessageHeaders ?? []).map((h) => [h.name.toLowerCase(), h.value.toLowerCase()]));
    return {
      id: m.id,
      fromName: m.from?.emailAddress?.name ?? "",
      fromEmail,
      subject: m.subject ?? "",
      body: plainText(m.uniqueBody?.content || m.bodyPreview || "").slice(0, 4000),
      receivedAt: new Date(m.receivedDateTime),
      automated:
        headers.has("list-unsubscribe") ||
        headers.has("list-id") ||
        ["bulk", "list", "junk"].includes(headers.get("precedence") ?? "") ||
        (headers.get("auto-submitted") ?? "no") !== "no" ||
        /no-?reply|do-?not-?reply|mailer-daemon|notifications?@|postmaster@/i.test(fromEmail),
    };
  });
}

/** Answers in the same conversation. Sent as plain text so line breaks stay as written. */
export async function outlookReply(token: string, messageId: string, text: string): Promise<void> {
  await requestJson("Outlook", `${GRAPH}/me/messages/${encodeURIComponent(messageId)}/reply`, {
    headers: { authorization: `Bearer ${token}` },
    body: { message: { body: { contentType: "Text", content: text } } },
  });
}
