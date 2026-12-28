import { and, asc, eq, gt } from "drizzle-orm";
import { toolAllowed } from "../billing/usage";
import type { Db } from "../db";
import { actions, launches, tasks, workspaces, type Action, type Connection, type Workspace } from "../db/schema";
import { publisherFor } from "../integrations/publishers";
import { CATALOG, missingMedia, PUBLISHER_CHANNELS, SIGNED_IN_POSTING } from "../integrations/catalog";
import { isConnected, listConnections } from "../store";
import type { IntegrationId } from "../types";
import type { Draft } from "./message";

/** Loads drafts together with what their Slack message shows around them. */

const shown = { action: actions, launchName: launches.name, taskTitle: tasks.title };

export async function findDraft(db: Db, draftId: string): Promise<{ workspace: Workspace; draft: Draft } | null> {
  const [row] = await db
    .select({ ...shown, workspace: workspaces })
    .from(actions)
    .innerJoin(launches, eq(actions.launchId, launches.id))
    .innerJoin(tasks, eq(actions.taskId, tasks.id))
    .innerJoin(workspaces, eq(actions.workspaceId, workspaces.id))
    .where(eq(actions.id, draftId))
    .limit(1);
  if (!row) return null;
  const { workspace, ...draft } = row;
  const connections = await listConnections(db, workspace.id);
  return { workspace, draft: { ...draft, youPost: youPost(workspace, draft.action, connections) } };
}

/** Drafts waiting for an OK that were written after the last alert, the soonest to go out first. */
export async function waitingDrafts(db: Db, workspace: Workspace, since: Date | null): Promise<Draft[]> {
  const rows = await db
    .select(shown)
    .from(actions)
    .innerJoin(launches, eq(actions.launchId, launches.id))
    .innerJoin(tasks, eq(actions.taskId, tasks.id))
    .where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "pending"), since ? gt(actions.createdAt, since) : undefined))
    .orderBy(asc(actions.scheduledFor), asc(actions.id));
  const connections = await listConnections(db, workspace.id);
  return rows.map((r) => ({ ...r, youPost: youPost(workspace, r.action, connections) }));
}

/** True when Ignita can only prepare the post: the tool has no posting of its own, and no sign in, Postiz or Buffer covers it. */
function youPost(workspace: Workspace, action: Action, connections: Map<IntegrationId, Connection>): boolean {
  const id = action.integrationId;
  if (CATALOG[id].connect.type !== "handoff") return false;
  if (SIGNED_IN_POSTING.includes(id) && isConnected(connections.get(id))) {
    return missingMedia(id, action.payload, action.assets.some((a) => a.type === "image")) !== null;
  }
  return !(PUBLISHER_CHANNELS.includes(id) && publisherFor(workspace, connections));
}
