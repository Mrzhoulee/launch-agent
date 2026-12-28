import type { IntegrationId } from "../types";
import { asanaProject, clickupList, trelloList, type AsanaSecrets, type ClickUpSecrets, type TrelloSecrets } from "./boards";
import { bufferChannels } from "./buffer";
import { ToolError } from "./http";
import { calendlyMe } from "./metrics";
import { airtableTable, hubspotCheck, type AirtableSecrets } from "./people";
import { wordpressCheck, type WordPressSecrets } from "./wordpress";

type Checked = { secrets: Record<string, string>; label: string };

/**
 * Tries a pasted key against the tool before it is saved, so a typo shows up
 * right away and not on launch day. It only reads, except that Airtable gets the
 * table Ignita fills. Returns what to store and the name to show, or null for
 * tools that are saved as typed.
 */
export async function tryConnection(id: IntegrationId, v: Record<string, string>): Promise<Checked | null> {
  try {
    switch (id) {
      case "buffer": {
        const channels = (await bufferChannels({ apiKey: v.apiKey! })).filter((c) => !c.isDisconnected);
        if (!channels.length) throw new ToolError("Link at least one social account in Buffer first, then connect again.");
        return { secrets: v, label: `${channels.length} ${channels.length === 1 ? "account" : "accounts"} in Buffer` };
      }
      case "wordpress": {
        const name = await wordpressCheck(v as WordPressSecrets);
        return { secrets: v, label: `${new URL(v.site!).hostname} as ${name}` };
      }
      case "trello": {
        const list = await trelloList(v as Omit<TrelloSecrets, "listId">);
        return { secrets: { ...v, listId: list.id }, label: `List ${list.name}` };
      }
      case "asana":
        return { secrets: v, label: `Project ${await asanaProject(v as AsanaSecrets)}` };
      case "clickup":
        return { secrets: v, label: `List ${await clickupList(v as ClickUpSecrets)}` };
      case "hubspot":
        await hubspotCheck({ token: v.token! });
        return { secrets: v, label: `Key ending ${v.token!.slice(-4)}` };
      case "airtable":
        return { secrets: { ...v, tableId: await airtableTable(v as Omit<AirtableSecrets, "tableId">) }, label: "Table Ignita people" };
      case "calendly": {
        const me = await calendlyMe(v.token!);
        return { secrets: { ...v, user: me.user }, label: me.name };
      }
      default:
        return null;
    }
  } catch (err) {
    throw plain(id, err);
  }
}

const NAMES: Partial<Record<IntegrationId, { name: string; place: string }>> = {
  buffer: { name: "Buffer", place: "key" },
  trello: { name: "Trello", place: "key and token" },
  asana: { name: "Asana", place: "token" },
  clickup: { name: "ClickUp", place: "token" },
  hubspot: { name: "HubSpot", place: "key" },
  airtable: { name: "Airtable", place: "token" },
  calendly: { name: "Calendly", place: "token" },
};

/** The everyday message for a refused key says to reconnect, which is wrong while connecting for the first time. */
function plain(id: IntegrationId, err: unknown): Error {
  const tool = NAMES[id];
  if (!(err instanceof ToolError) || !tool || err.status === undefined) return err instanceof Error ? err : new ToolError(String(err));
  if (err.status === 401) return new ToolError(`${tool.name} did not accept that ${tool.place}. Copy it again and check nothing is missing.`, 401);
  if (err.status === 403) return new ToolError(`That ${tool.name} ${tool.place} is missing a permission. Check the note under the field and make a new one.`, 403);
  if (err.status === 404) return new ToolError(`${tool.name} could not find that. Check the link, and that your account can open it.`, 404);
  return err;
}
