import { and, asc, eq } from "drizzle-orm";
import { decryptJson, encryptJson } from "./crypto";
import { defaultTimezone } from "./config";
import type { Db } from "./db";
import { activity, connections, workspaces, type Connection, type Workspace } from "./db/schema";
import { newId } from "./ids";
import type { IntegrationId, Trust } from "./types";

/** Creates a company workspace. Every query in the app is scoped by workspace id. */
export async function createWorkspace(db: Db, input: { name: string; timezone?: string; senderName?: string }): Promise<Workspace> {
  const row: Workspace = {
    id: newId("ws"),
    name: input.name,
    timezone: input.timezone ?? defaultTimezone(),
    lookaheadHours: 48,
    quietStart: 22,
    quietEnd: 7,
    paused: false,
    senderName: input.senderName ?? "",
    voice: "",
    bannedWords: [],
    alertChannel: null,
    lastAlertAt: null,
    plan: "free",
    planStatus: null,
    planRenewsAt: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    referralCode: null,
    referredBy: null,
    bonusActions: 0,
    bonusEarned: 0,
    earlyOfferAt: null,
    freeMonthsPending: 0,
    sharedOnXAt: null,
    createdAt: new Date(),
  };
  await db.insert(workspaces).values(row);
  return row;
}

export async function listWorkspaces(db: Db): Promise<Workspace[]> {
  return db.select().from(workspaces).orderBy(asc(workspaces.createdAt));
}

export async function getWorkspaceById(db: Db, id: string): Promise<Workspace | undefined> {
  const [row] = await db.select().from(workspaces).where(eq(workspaces.id, id)).limit(1);
  return row;
}

export async function logActivity(
  db: Db,
  entry: {
    workspaceId: string;
    launchId?: string | null;
    runId?: string | null;
    userId?: string | null;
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
    userId: entry.userId ?? null,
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
