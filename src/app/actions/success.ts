"use server";

import { revalidatePath } from "next/cache";
import { ClaudeBusyError, ClaudeUnavailableError } from "@/lib/agent/claude";
import { requireWorkspace } from "@/lib/auth/session";
import { LimitError } from "@/lib/billing/usage";
import { reviewMessages, SuccessError } from "@/lib/success/review";
import type { Result } from "./types";

/** Claude compares the messages that got replies with the ones that did not. One Claude action. */
export async function reviewMessagesAction(): Promise<Result> {
  const { db, workspace } = await requireWorkspace();
  try {
    await reviewMessages(db, workspace);
  } catch (err) {
    if (err instanceof SuccessError || err instanceof LimitError || err instanceof ClaudeUnavailableError || err instanceof ClaudeBusyError) {
      return { error: err.message };
    }
    console.error("Success rate review failed", err);
    return { error: "The review did not finish. Try again in a minute." };
  }
  // The layout too: this may have been the last free action, which brings up the upgrade banner.
  revalidatePath("/app", "layout");
  return { message: "Review ready." };
}
