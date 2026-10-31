import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth/session";
import { hasClaude } from "@/lib/config";
import { claudeMessages } from "@/lib/db/schema";
import { ClaudeChat } from "@/components/claude-chat";

export const metadata: Metadata = { title: "Ask Claude" };
export const dynamic = "force-dynamic";

export default async function ClaudePage() {
  const { db, workspace } = await requireWorkspace();
  const history = await db.select().from(claudeMessages).where(eq(claudeMessages.workspaceId, workspace.id)).orderBy(asc(claudeMessages.createdAt)).limit(200);
  const enabled = hasClaude();

  return (
    <div className="max-w-[820px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Ask Claude</h1>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-slate">
        Claude manages your launches for you. Describe a launch and it sets it up, ask what is left and it checks, say what
        changed and it fixes the plan.
      </p>
      {!enabled ? (
        <p className="mt-5 rounded-md border border-rule bg-white px-4 py-3 text-[15px]">
          Claude is not connected yet. Add ANTHROPIC_API_KEY to the server environment to switch it on.
        </p>
      ) : null}
      <div className="mt-8">
        <ClaudeChat enabled={enabled} initial={history.map((m) => ({ id: m.id, role: m.role, content: m.content, changes: m.changes }))} />
      </div>
    </div>
  );
}
