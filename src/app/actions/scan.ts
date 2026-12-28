"use server";

import { headers } from "next/headers";
import { ClaudeBusyError, ClaudeUnavailableError } from "@/lib/agent/claude";
import { hashIp, runScan, ScanError } from "@/lib/agent/scan";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import type { ScanReport } from "@/lib/types";

/** The visitor's address as Vercel passes it. Only its salted hash is kept. */
async function visitorIp(): Promise<string | null> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip")?.trim() || null;
}

/** Scans a product page. Works signed in or not; visitors who are not signed in get a few free scans a day. */
export async function scanAction(link: string): Promise<{ error?: string; id?: string; report?: ScanReport }> {
  try {
    const session = await getSession();
    const ip = await visitorIp();
    const db = session?.db ?? (await getDb());
    const row = await runScan(db, String(link ?? "").slice(0, 2000), {
      workspaceId: session?.workspace.id ?? null,
      userId: session?.user.id ?? null,
      ipHash: ip ? hashIp(ip) : null,
    });
    return { id: row.id, report: row.report };
  } catch (err) {
    if (err instanceof ScanError || err instanceof ClaudeBusyError) return { error: err.message };
    if (err instanceof ClaudeUnavailableError) return { error: "The scan is resting right now. Try again in a little while." };
    console.error("Product scan failed", err);
    return { error: "The scan failed. Try again in a moment." };
  }
}
