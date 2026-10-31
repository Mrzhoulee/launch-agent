import { NextResponse, type NextRequest } from "next/server";
import { tick } from "@/lib/agent/night-shift";
import { getDb } from "@/lib/db";
import { getWorkspace } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Hourly scheduler entry point. Sends approved work that is due and starts the
 * night shift once per night. Protected by CRON_SECRET (required in production).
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
  const workspace = await getWorkspace(db);
  const result = await tick(db, workspace);
  return NextResponse.json({ ok: true, ...result });
}
