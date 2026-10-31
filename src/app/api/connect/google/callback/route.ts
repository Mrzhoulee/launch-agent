import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { exchangeGoogleCode } from "@/lib/integrations/google";
import { getWorkspace, logActivity, upsertConnection } from "@/lib/store";

/** Finishes Google sign in and stores the encrypted tokens. */
export async function GET(req: NextRequest) {
  const done = (query: string) => {
    const res = NextResponse.redirect(new URL(`/integrations?${query}`, req.url));
    res.cookies.delete({ name: "google_oauth", path: "/api/connect/google" });
    return res;
  };

  const params = req.nextUrl.searchParams;
  if (params.get("error")) return done("error=google_denied");

  const [expected, scope] = (req.cookies.get("google_oauth")?.value ?? "").split(".");
  const state = params.get("state") ?? "";
  const code = params.get("code");
  if (!expected || !code || !safeEqual(expected, state) || (scope !== "gmail" && scope !== "calendar")) {
    return done("error=google_state");
  }

  try {
    const { secrets, email } = await exchangeGoogleCode(code);
    const integrationId = scope === "gmail" ? "gmail" : "google_calendar";
    const db = await getDb();
    const workspace = await getWorkspace(db);
    await upsertConnection(db, { workspaceId: workspace.id, integrationId, secrets, label: email, connected: true });
    await logActivity(db, {
      workspaceId: workspace.id,
      level: "success",
      message: `Connected ${scope === "gmail" ? "Gmail" : "Google Calendar"}${email ? ` as ${email}` : ""}.`,
    });
    return done(`connected=${integrationId}`);
  } catch (err) {
    console.error("Google connect failed", err);
    return done("error=google_exchange");
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
