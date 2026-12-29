"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ClaudeBusyError, ClaudeUnavailableError } from "@/lib/agent/claude";
import { LaunchScoreError, scoreLaunch } from "@/lib/agent/launch-score";
import { requireWorkspace } from "@/lib/auth/session";
import { LimitError } from "@/lib/billing/usage";
import { launches } from "@/lib/db/schema";
import { logActivity } from "@/lib/store";
import type { Result } from "./types";

/** Claude scores how likely this launch is to reach its goal. One Claude action. */
export async function scoreLaunchAction(launchId: string, notes: string): Promise<Result> {
  const { db, workspace, user } = await requireWorkspace();
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) return { error: "That launch no longer exists." };
  try {
    const { report } = await scoreLaunch(db, workspace, launch, notes);
    await logActivity(db, { workspaceId: workspace.id, launchId: launch.id, userId: user.id, message: `Claude scored this launch's success rate: ${report.score} out of 100.` });
  } catch (err) {
    if (err instanceof LaunchScoreError || err instanceof LimitError || err instanceof ClaudeUnavailableError || err instanceof ClaudeBusyError) return { error: err.message };
    console.error("Launch score failed", err);
    return { error: "The score did not finish. Try again in a minute." };
  }
  // The layout too: this may have been the last free action, which brings up the upgrade banner.
  revalidatePath("/app", "layout");
  return { message: "Score ready." };
}
