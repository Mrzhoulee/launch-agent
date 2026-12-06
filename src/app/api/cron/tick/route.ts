import { timingSafeEqual } from "node:crypto";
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
/** Compares without leaking timing, and ignores spaces or line breaks pasted around the secret. */
function matches(given: string, expected: string): boolean {
  const a = Buffer.from(given.trim());
  const b = Buffer.from(expected.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret) {
    const header = req.headers.get("authorization") ?? "";
    const given = header.replace(/^Bearer\s*/i, "").trim();
    // Saying which side is wrong reveals nothing about the secret itself.
    if (!given) {
      return NextResponse.json(
        { error: "Unauthorized", reason: "No secret was sent. In GitHub, add CRON_SECRET under Repository secrets, not Environment secrets." },
        { status: 401 },
      );
    }
    if (!matches(given, secret)) {
      return NextResponse.json(
        { error: "Unauthorized", reason: "The secret sent does not match CRON_SECRET on the live site. Put the same value in Vercel and GitHub, then redeploy." },
        { status: 401 },
      );
    }
  } else if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Set CRON_SECRET to enable the scheduler." }, { status: 503 });
  }

  const db = await getDb();
  const results = await tickAll(db);
  return NextResponse.json({ ok: true, workspaces: results.length, results });
}
