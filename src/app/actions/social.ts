"use server";

import { requireWorkspace } from "@/lib/auth/session";
import { googleToken } from "@/lib/integrations/execute";
import { CATALOG } from "@/lib/integrations/catalog";
import { ToolError } from "@/lib/integrations/http";
import { freshToken } from "@/lib/integrations/oauth";
import { analyticsProperties, type AnalyticsProperty, type AnalyticsSecrets } from "@/lib/integrations/metrics";
import { publisherFor } from "@/lib/integrations/publishers";
import { pinterestBoards, usablePinterest, type PinterestBoard, type PinterestSecrets } from "@/lib/integrations/pinterest";
import { tiktokAudited, tiktokCreator, type TikTokCreator, type TikTokSecrets } from "@/lib/integrations/social";
import { getConnection, listConnections, readSecrets, upsertConnection } from "@/lib/store";
import { revalidatePath } from "next/cache";
import type { Result } from "./types";

export type TikTokAccount =
  | ({ state: "signed_in"; audited: boolean } & TikTokCreator)
  | { state: "publisher"; name: string; everyoneOnly: boolean }
  | { state: "none" }
  | { state: "error"; error: string };

/** The TikTok account a clip would go out on, read fresh from TikTok each time the editor opens. */
export async function tiktokAccountAction(): Promise<TikTokAccount> {
  const { db, workspace } = await requireWorkspace();
  const connection = await getConnection(db, workspace.id, "tiktok");
  const s = readSecrets<TikTokSecrets>(connection);
  if (connection && s?.accessToken) {
    try {
      const creator = await tiktokCreator(await freshToken(db, connection, "tiktok", s));
      return { state: "signed_in", audited: tiktokAudited(), ...creator };
    } catch (err) {
      return { state: "error", error: err instanceof ToolError ? err.message : "TikTok could not be reached. Try again in a minute." };
    }
  }
  const publisher = publisherFor(workspace, await listConnections(db, workspace.id));
  return publisher ? { state: "publisher", name: CATALOG[publisher].name, everyoneOnly: publisher === "buffer" } : { state: "none" };
}

async function pinterest() {
  const { db, workspace } = await requireWorkspace();
  const connection = await getConnection(db, workspace.id, "pinterest");
  const s = readSecrets<PinterestSecrets>(connection);
  if (!connection || !s?.accessToken) return null;
  const token = await freshToken(db, connection, "pinterest", usablePinterest(s));
  return { db, workspace, boards: await pinterestBoards(token) };
}

/** The person's boards, read from Pinterest when they want to change where Pins go. */
export async function pinterestBoardsAction(): Promise<{ boards: PinterestBoard[] } | { error: string }> {
  try {
    const p = await pinterest();
    return p ? { boards: p.boards } : { error: "Sign in with Pinterest first." };
  } catch (err) {
    return { error: err instanceof ToolError ? err.message : "Pinterest could not be reached. Try again in a minute." };
  }
}

export async function setPinterestBoardAction(boardId: string): Promise<Result> {
  try {
    const p = await pinterest();
    if (!p) return { error: "Sign in with Pinterest first." };
    const board = p.boards.find((b) => b.id === boardId);
    if (!board) return { error: "That board is not on your Pinterest account any more." };
    // Read again: getting the boards may have saved a refreshed token.
    const s = readSecrets<PinterestSecrets>(await getConnection(p.db, p.workspace.id, "pinterest"));
    if (!s) return { error: "Sign in with Pinterest first." };
    await upsertConnection(p.db, {
      workspaceId: p.workspace.id,
      integrationId: "pinterest",
      secrets: { ...s, boardId: board.id, boardName: board.name },
      label: `Board: ${board.name}`,
    });
  } catch (err) {
    return { error: err instanceof ToolError ? err.message : "Pinterest could not be reached. Try again in a minute." };
  }
  revalidatePath("/app", "layout");
  return {};
}

async function analytics() {
  const { db, workspace } = await requireWorkspace();
  const connection = await getConnection(db, workspace.id, "google_analytics");
  const s = readSecrets<AnalyticsSecrets>(connection);
  if (!connection || !s?.refreshToken) return null;
  const properties = await analyticsProperties(await googleToken(db, connection, s));
  // Read again, because getting a fresh token saves a new copy.
  const latest = readSecrets<AnalyticsSecrets>(await getConnection(db, workspace.id, "google_analytics")) ?? s;
  return { db, workspace, properties, secrets: latest };
}

/** The websites in the person's Google Analytics, read when they want to change which one counts. */
export async function analyticsPropertiesAction(): Promise<{ items: AnalyticsProperty[] } | { error: string }> {
  try {
    const a = await analytics();
    return a ? { items: a.properties } : { error: "Connect Google Analytics first." };
  } catch (err) {
    return { error: err instanceof ToolError ? err.message : "Google Analytics could not be reached. Try again in a minute." };
  }
}

export async function setAnalyticsPropertyAction(id: string): Promise<Result> {
  try {
    const a = await analytics();
    const property = a?.properties.find((p) => p.id === id);
    if (!a || !property) return { error: "That website is not in your Google Analytics any more." };
    await upsertConnection(a.db, {
      workspaceId: a.workspace.id,
      integrationId: "google_analytics",
      secrets: { ...a.secrets, property: property.id, propertyName: property.name },
      label: property.name,
      connected: true,
    });
  } catch (err) {
    return { error: err instanceof ToolError ? err.message : "That could not be saved. Try again." };
  }
  revalidatePath("/app", "layout");
  return {};
}
