import { and, asc, eq } from "drizzle-orm";
import { decryptJson, encryptJson } from "./crypto";
import { defaultTimezone } from "./config";
import type { Db } from "./db";
import { activity, connections, workspaces, type Connection, type Workspace } from "./db/schema";
import { newId } from "./ids";
import type { IntegrationId, Trust } from "./types";

/**
 * Returns the current workspace. Until auth lands there is one workspace per database,
 * created on first use. Every query is already scoped by workspace id.
 */
export async function getWorkspace(db: Db): Promise<Workspace> {
  const [existing] = await db.select().from(workspaces).orderBy(asc(workspaces.createdAt)).limit(1);
  if (existing) return existing;
  const row: Workspace = {
    id: newId("ws"),
    name: "My company",
    timezone: defaultTimezone(),
    nightHour: 2,
    lastNightRun: null,
    createdAt: new Date(),
  };
  await db.insert(workspaces).values(row);
  return row;
}

export async function logActivity(
  db: Db,
  entry: {
    workspaceId: string;
    launchId?: string | null;
    runId?: string | null;
    level?: "info" | "success" | "warning" | "error";
    message: string;
    at?: Date;
  },
): Promise<void> {
  await db.insert(activity).values({
    id: newId("act"),
    workspaceId: entry.workspaceId,
    launchId: entry.launchId ?? null,
    runId: entry.runId ?? null,
    level: entry.level ?? "info",
    message: entry.message,
    createdAt: entry.at ?? new Date(),
  });
}

export async function listConnections(db: Db, workspaceId: string): Promise<Map<IntegrationId, Connection>> {
  const rows = await db.select().from(connections).where(eq(connections.workspaceId, workspaceId));
  return new Map(rows.map((r) => [r.integrationId, r]));
}

export async function getConnection(
  db: Db,
  workspaceId: string,
  integrationId: IntegrationId,
): Promise<Connection | undefined> {
  const [row] = await db
    .select()
    .from(connections)
    .where(and(eq(connections.workspaceId, workspaceId), eq(connections.integrationId, integrationId)))
    .limit(1);
  return row;
}

/** Creates or updates a connection. Secrets are encrypted before they are stored. */
export async function upsertConnection(
  db: Db,
  input: {
    workspaceId: string;
    integrationId: IntegrationId;
    secrets?: unknown;
    label?: string | null;
    trust?: Trust;
    connected?: boolean;
  },
): Promise<void> {
  const existing = await getConnection(db, input.workspaceId, input.integrationId);
  const sealed = input.secrets === undefined ? undefined : input.secrets === null ? null : encryptJson(input.secrets);
  if (existing) {
    await db
      .update(connections)
      .set({
        ...(sealed !== undefined ? { secrets: sealed } : {}),
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.trust ? { trust: input.trust } : {}),
        ...(input.connected === true ? { connectedAt: new Date() } : {}),
        ...(input.connected === false ? { connectedAt: null, secrets: null, label: null } : {}),
      })
      .where(eq(connections.id, existing.id));
    return;
  }
  await db.insert(connections).values({
    id: newId("con"),
    workspaceId: input.workspaceId,
    integrationId: input.integrationId,
    trust: input.trust ?? "ask",
    secrets: sealed ?? null,
    label: input.label ?? null,
    connectedAt: input.connected ? new Date() : null,
  });
}

export function readSecrets<T>(connection: Connection | undefined): T | undefined {
  if (!connection?.secrets || !connection.connectedAt) return undefined;
  return decryptJson<T>(connection.secrets);
}

export function isConnected(connection: Connection | undefined): boolean {
  return Boolean(connection?.connectedAt);
}
