import { asanaProjectId, clickupListId, trelloBoardId } from "./boards";
import { isEmail } from "./google";
import { CATALOG, type Field } from "./catalog";
import { hostAllowed } from "./http";
import { mastodonServer } from "./mastodon";
import { airtableBaseId } from "./people";
import { notionPageId } from "./prep";
import { blueskyHandle } from "./publish";
import { wordpressSite } from "./wordpress";
import type { IntegrationId } from "../types";

/**
 * Validates what a person typed to connect a tool. Returns the secrets to store
 * (encrypted) and a label that is safe to show, or an error message.
 */
export function validateFields(
  id: IntegrationId,
  input: Record<string, string>,
): { ok: true; secrets: Record<string, string>; label: string } | { ok: false; error: string } {
  const meta = CATALOG[id];
  if (meta.connect.type !== "fields") return { ok: false, error: `${meta.name} does not connect this way.` };

  const values: Record<string, string> = {};
  for (const field of meta.connect.fields) {
    const value = (input[field.name] ?? "").trim();
    if (!value && !field.optional) return { ok: false, error: `Add the ${field.label.toLowerCase()}.` };
    if (value.length > 2000) return { ok: false, error: `The ${field.label.toLowerCase()} is too long.` };
    const problem = value ? checkField(field, value, meta.name) : null;
    if (problem) return { ok: false, error: problem };
    values[field.name] = value;
  }

  const extra = checkTool(id, values);
  if (extra) return { ok: false, error: extra };
  return { ok: true, secrets: values, label: labelFor(id, values) };
}

function checkField(field: Field, value: string, tool: string): string | null {
  if (field.hosts && !hostAllowed(value, field.hosts)) {
    const hosts = field.hosts.map((h) => h.replace(/^\./, ""));
    return `Paste the ${field.label.replace(/ URL$/, "").replace(/^./, (c) => c.toLowerCase())} link from ${tool}. It must be an https link on ${hosts.length > 2 ? `${hosts.slice(0, -1).join(", ")} or ${hosts.at(-1)}` : hosts.join(" or ")}.`;
  }
  return null;
}

function checkTool(id: IntegrationId, v: Record<string, string>): string | null {
  switch (id) {
    case "mailchimp":
      if (!/-[a-z]+\d+$/.test(v.apiKey ?? "")) return "That Mailchimp key should end with a data center, such as -us21.";
      if (!isEmail(v.replyTo ?? "")) return "Use a valid reply to email.";
      return null;
    case "resend": {
      const address = (v.from ?? "").match(/<([^>]+)>/)?.[1] ?? v.from ?? "";
      return isEmail(address) ? null : "Use a from address like Otto <otto@yourdomain.com>.";
    }
    case "notion":
      return notionPageId(v.parentPage ?? "") ? null : "Paste the full link to the Notion page.";
    case "telegram":
      if (!/^\d+:[\w-]{20,}$/.test(v.botToken ?? "")) return "That does not look like a Telegram bot token.";
      if (!/^(@[\w]{4,}|-?\d+)$/.test(v.chatId ?? "")) return "Use @channelname or a numeric chat id.";
      return null;
    case "bluesky":
      v.handle = blueskyHandle(v.handle ?? "");
      if (!/^[\w.-]+\.[a-z]{2,}$/i.test(v.handle)) return "Use your full handle, like yourname.bsky.social.";
      return null;
    case "mastodon": {
      const server = mastodonServer(v.server ?? "");
      if (!server) return "Use your server's address, like mastodon.social.";
      v.server = server;
      return null;
    }
    case "stripe":
      return /^(rk|sk)_(live|test)_/.test(v.apiKey ?? "") ? null : "Use a Stripe restricted key starting with rk_.";
    case "plausible":
      return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(v.siteId ?? "") ? null : "Use the site domain exactly as it appears in Plausible.";
    case "wordpress": {
      const site = wordpressSite(v.site ?? "");
      if (!site) return "Use your site's address, like https://yourblog.com.";
      if ((v.username ?? "").includes(":")) return "Use your WordPress username, without a colon.";
      v.site = site;
      return null;
    }
    case "trello": {
      const board = trelloBoardId(v.board ?? "");
      if (!board) return "Paste the board's link, like https://trello.com/b/AbCd1234/launch.";
      if (!/^\w{16,}$/.test(v.apiKey ?? "")) return "That does not look like a Trello API key.";
      if (!/^\w{32,}$/.test(v.token ?? "")) return "That does not look like a Trello token. It is the long one, next to the key.";
      v.board = board;
      return null;
    }
    case "asana": {
      const project = asanaProjectId(v.project ?? "");
      if (!project) return "Open the project in Asana and paste its link.";
      v.project = project;
      return null;
    }
    case "airtable": {
      const base = airtableBaseId(v.base ?? "");
      if (!base) return "Open the base in Airtable and paste its link. It has app in it, like airtable.com/appAbCd1234efGh56.";
      v.base = base;
      return null;
    }
    case "clickup": {
      const list = clickupListId(v.list ?? "");
      if (!list) return "Copy the link of a list in ClickUp. A folder, space or task link does not work.";
      if (!/^pk_\w+$/.test(v.token ?? "")) return "Use a ClickUp API token starting with pk_.";
      v.list = list;
      return null;
    }
    default:
      return null;
  }
}

function labelFor(id: IntegrationId, v: Record<string, string>): string {
  switch (id) {
    case "bluesky":
      return `@${v.handle}`;
    case "mastodon":
      return v.server ?? "Connected";
    case "telegram":
      return v.chatId ?? "Connected";
    case "resend":
      return v.from ?? "Connected";
    case "mailchimp":
      return `Audience ${v.audienceId}`;
    case "plausible":
      return v.siteId ?? "Connected";
    case "linear":
      return v.teamKey ? `Team ${v.teamKey}` : "First team";
    case "notion":
      return "Parent page set";
    default: {
      const secret = v.url ?? v.apiKey ?? v.token ?? "";
      return secret ? `Ending ${secret.slice(-4)}` : "Connected";
    }
  }
}
