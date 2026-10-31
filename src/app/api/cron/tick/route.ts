import { NextResponse, type NextRequest } from "next/server";
import { tickAll } from "@/lib/agent/runner";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Scheduler entry point. Call it every hour. For every workspace the agent drafts what is
 * coming up, sends approved work that is due and alerts the team. This is what keeps
 * launches running with every laptop closed.
 * Protected by CRON_SECRET, which is required in production.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    if (req.headers.get("authorization") !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Set CRON_SECRET to enable the scheduler." }, { status: 503 });
  }

  const db = await getDb();
  const results = await tickAll(db);
  return NextResponse.json({ ok: true, workspaces: results.length, results });
}
