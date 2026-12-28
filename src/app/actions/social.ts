"use server";

import { requireWorkspace } from "@/lib/auth/session";
import { toolAllowed } from "@/lib/billing/usage";
import { ToolError } from "@/lib/integrations/http";
import { freshToken } from "@/lib/integrations/oauth";
import { pinterestBoards, type PinterestBoard, type PinterestSecrets } from "@/lib/integrations/pinterest";
import { tiktokAudited, tiktokCreator, type TikTokCreator, type TikTokSecrets } from "@/lib/integrations/social";
import { getConnection, isConnected, readSecrets, upsertConnection } from "@/lib/store";
import { revalidatePath } from "next/cache";
import type { Result } from "./types";

export type TikTokAccount =
  | ({ state: "signed_in"; audited: boolean } & TikTokCreator)
  | { state: "postiz" }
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
  const postiz = toolAllowed(workspace, "postiz") && isConnected(await getConnection(db, workspace.id, "postiz"));
  return { state: postiz ? "postiz" : "none" };
}

async function pinterest() {
  const { db, workspace } = await requireWorkspace();
  const connection = await getConnection(db, workspace.id, "pinterest");
  const s = readSecrets<PinterestSecrets>(connection);
  if (!connection || !s?.accessToken) return null;
  const token = await freshToken(db, connection, "pinterest", s);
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
