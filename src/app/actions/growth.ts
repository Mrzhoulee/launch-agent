"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ClaudeBusyError, ClaudeUnavailableError } from "@/lib/agent/claude";
import { LaunchError } from "@/lib/agent/launches";
import { addTeardownIdea, runTeardown, TeardownError } from "@/lib/agent/teardown";
import { refreshWatches, unwatchThread, watchThread, WatchError } from "@/lib/war-room";
import { requireWorkspace } from "@/lib/auth/session";
import { LimitError } from "@/lib/billing/usage";
import { launches } from "@/lib/db/schema";
import { featureUnlocked, launchedFriends, unlockMessage, type Feature } from "@/lib/referrals";
import type { Result } from "./types";

function known(err: unknown): string | null {
  if (
    err instanceof TeardownError ||
    err instanceof WatchError ||
    err instanceof LimitError ||
    err instanceof LaunchError ||
    err instanceof ClaudeUnavailableError ||
    err instanceof ClaudeBusyError
  ) {
    return err.message;
  }
  return null;
}

async function launchFor(launchId: string, feature: Feature) {
  const session = await requireWorkspace();
  const { db, workspace } = session;
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) return { error: "That launch no longer exists." } as const;
  if (!featureUnlocked(workspace, feature, await launchedFriends(db, workspace.id))) return { error: unlockMessage(feature) } as const;
  return { ...session, launch } as const;
}

/** Claude tears down a competitor's launch. One Claude action. */
export async function runTeardownAction(launchId: string, url: string): Promise<Result> {
  const ctx = await launchFor(launchId, "teardown");
  if ("error" in ctx) return { error: ctx.error };
  try {
    await runTeardown(ctx.db, ctx.workspace, ctx.launch, url);
  } catch (err) {
    const message = known(err);
    if (message) return { error: message };
    console.error("Teardown failed", err);
    return { error: "The teardown did not finish. Try again in a minute." };
  }
  revalidatePath(`/app/launches/${launchId}/teardown`);
  return { message: "Teardown ready." };
}

export async function addTeardownIdeaAction(launchId: string, teardownId: string, index: number): Promise<Result> {
  const ctx = await launchFor(launchId, "teardown");
  if ("error" in ctx) return { error: ctx.error };
  try {
    await addTeardownIdea(ctx.db, ctx.workspace, ctx.launch, teardownId, index, ctx.user.id);
  } catch (err) {
    const message = known(err);
    if (message) return { error: message };
    throw err;
  }
  revalidatePath(`/app/launches/${launchId}/teardown`);
  revalidatePath(`/app/launches/${launchId}`);
  return { message: "Added to the plan." };
}

/** Starts watching a link in the war room. */
export async function watchThreadAction(launchId: string, url: string, selfHandle: string): Promise<Result> {
  const ctx = await launchFor(launchId, "war_room");
  if ("error" in ctx) return { error: ctx.error };
  try {
    await watchThread(ctx.db, ctx.workspace, ctx.launch, url, selfHandle);
    await refreshWatches(ctx.db, ctx.workspace, ctx.launch, { force: true });
  } catch (err) {
    const message = known(err);
    if (message) return { error: message };
    throw err;
  }
  revalidatePath(`/app/launches/${launchId}/war-room`);
  return { message: "Watching it." };
}

export async function unwatchThreadAction(launchId: string, threadId: string): Promise<Result> {
  const ctx = await launchFor(launchId, "war_room");
  if ("error" in ctx) return { error: ctx.error };
  await unwatchThread(ctx.db, ctx.launch, threadId);
  revalidatePath(`/app/launches/${launchId}/war-room`);
  return {};
}

/** Pulls new comments from watched threads into the inbox. The war room calls this every couple of minutes. */
export async function refreshWarRoomAction(launchId: string): Promise<Result & { added?: number }> {
  const ctx = await launchFor(launchId, "war_room");
  if ("error" in ctx) return { error: ctx.error };
  try {
    const added = await refreshWatches(ctx.db, ctx.workspace, ctx.launch);
    if (added > 0) revalidatePath(`/app/launches/${launchId}/war-room`);
    return { added };
  } catch (err) {
    const message = known(err);
    if (message) return { error: message };
    console.error("War room refresh failed", err);
    return { error: "Could not check for new comments. It tries again in a moment." };
  }
}
