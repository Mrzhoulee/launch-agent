import { toolAllowed } from "../billing/usage";
import type { Connection, Workspace } from "../db/schema";
import { isConnected } from "../store";
import type { IntegrationId } from "../types";
import { PUBLISHERS, type Publisher } from "./catalog";

/** The tool that posts to every social account through one connection, when this workspace has one: Postiz or Buffer. */
export function publisherFor(workspace: Workspace, connections: Map<IntegrationId, Connection>): Publisher | null {
  return PUBLISHERS.find((p) => toolAllowed(workspace, p) && isConnected(connections.get(p))) ?? null;
}
