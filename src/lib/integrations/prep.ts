import type { Launch, Task } from "../db/schema";
import { formatDay } from "../time";
import type { ChecklistItem } from "../types";
import { CATALOG } from "./catalog";
import { requestJson, ToolError } from "./http";

/** Planning tools that receive the launch prep: Notion and Linear. */

// Notion

export type NotionSecrets = { token: string; parentPage: string };

/** Pulls the 32 character page id out of a Notion link or a raw id. */
export function notionPageId(input: string): string | null {
  const compact = input.replace(/-/g, "");
  const match = compact.match(/([0-9a-f]{32})(?:[?#].*)?$/i) ?? compact.match(/([0-9a-f]{32})/i);
  if (!match) return null;
  const id = match[1]!.toLowerCase();
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}

const rich = (content: string) => [{ type: "text", text: { content: content.slice(0, 1900) } }];

export async function notionPublish(
  secrets: NotionSecrets,
  launch: Launch,
  plan: Task[],
): Promise<{ url: string }> {
  const parent = notionPageId(secrets.parentPage);
  if (!parent) throw new ToolError("The Notion parent page link is not valid. Paste the full page link.");

  const blocks: unknown[] = [
    { object: "block", type: "callout", callout: { rich_text: rich(`Launches ${formatDay(launch.launchDate)}. Goal: ${launch.goal}`), icon: { emoji: "🚀" } } },
    { object: "block", type: "heading_2", heading_2: { rich_text: rich("What we are launching") } },
    { object: "block", type: "paragraph", paragraph: { rich_text: rich(launch.product) } },
    { object: "block", type: "paragraph", paragraph: { rich_text: rich(`For ${launch.audience}`) } },
    { object: "block", type: "heading_2", heading_2: { rich_text: rich("Readiness checklist") } },
    ...launch.checklist.map((item) => ({ object: "block", type: "to_do", to_do: { rich_text: rich(item.label), checked: item.done } })),
    { object: "block", type: "heading_2", heading_2: { rich_text: rich("Plan") } },
    ...plan
      .filter((t) => t.status !== "skipped")
      .map((t) => ({
        object: "block",
        type: "bulleted_list_item",
        bulleted_list_item: { rich_text: rich(`${formatDay(t.dueDate)} ${t.dueTime}  ${CATALOG[t.channel].name}: ${t.title}. ${t.brief}`) },
      })),
  ];

  const page = await requestJson<{ url: string }>("Notion", "https://api.notion.com/v1/pages", {
    headers: { authorization: `Bearer ${secrets.token}`, "notion-version": "2022-06-28" },
    body: {
      parent: { page_id: parent },
      properties: { title: { title: rich(`${launch.name} launch plan`) } },
      // Notion accepts at most 100 blocks per request.
      children: blocks.slice(0, 100),
    },
  });
  return { url: page.url };
}

// Linear

/** A pasted personal API key, or a sign in on Linear's website (accessToken). */
export type LinearSecrets = { apiKey?: string; accessToken?: string; refreshToken?: string; expiresAt?: number; teamKey?: string };

async function linear<T>(secrets: LinearSecrets, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await requestJson<{ data?: T; errors?: Array<{ message: string }> }>("Linear", "https://api.linear.app/graphql", {
    headers: { authorization: secrets.accessToken ? `Bearer ${secrets.accessToken}` : (secrets.apiKey ?? "") },
    body: { query, variables },
  });
  if (res.errors?.length) throw new ToolError(`Linear: ${res.errors[0]!.message}`);
  if (!res.data) throw new ToolError("Linear returned no data.");
  return res.data;
}

export async function linearCreateIssues(
  secrets: LinearSecrets,
  launch: Launch,
  items: ChecklistItem[],
): Promise<{ created: number; url: string | null }> {
  const { teams } = await linear<{ teams: { nodes: Array<{ id: string; key: string; name: string }> } }>(
    secrets,
    "query { teams { nodes { id key name } } }",
  );
  const team = secrets.teamKey
    ? teams.nodes.find((t) => t.key.toLowerCase() === secrets.teamKey!.toLowerCase())
    : teams.nodes[0];
  if (!team) throw new ToolError(secrets.teamKey ? `No Linear team with key ${secrets.teamKey}.` : "No Linear team found.");

  let url: string | null = null;
  let created = 0;
  for (const item of items) {
    const res = await linear<{ issueCreate: { success: boolean; issue: { url: string } | null } }>(
      secrets,
      "mutation ($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { url } } }",
      {
        input: {
          teamId: team.id,
          title: `${launch.name}: ${item.label}`,
          description: `Launch readiness item for ${launch.name}, launching ${formatDay(launch.launchDate)}.`,
          dueDate: launch.launchDate,
        },
      },
    );
    if (res.issueCreate.success) {
      created++;
      url ??= res.issueCreate.issue?.url ?? null;
    }
  }
  return { created, url };
}
