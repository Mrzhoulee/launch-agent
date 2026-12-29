import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { tickAll } from "@/lib/agent/runner";
import { runQueuedEmailSearches } from "@/lib/sales/emails";
import { getDb } from "@/lib/db";
import { giveMissedEarlyOffers } from "@/lib/early-offer";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Scheduler entry point. Vercel calls it every 5 minutes, GitHub hourly as a backup. For every workspace the agent drafts what is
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
  const started = Date.now();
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
  // Before the run, so a workspace that had none left can use its new actions right away.
  const earlyOffers = await giveMissedEarlyOffers(db).catch((err) => {
    console.error("Early offers failed", err);
    return null;
  });
  const results = await tickAll(db);
  // Email searches people started finish here. No new one starts after 170 seconds, so the run ends inside its limit.
  const emails = await runQueuedEmailSearches(db, started + 170_000).catch((err) => {
    console.error("Email searches failed", err);
    return null;
  });
  return NextResponse.json({ ok: true, workspaces: results.length, results, emails, earlyOffers });
}
