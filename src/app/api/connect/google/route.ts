import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { toolAllowed } from "@/lib/billing/usage";
import { hasGoogleOAuth } from "@/lib/config";
import { googleAuthUrl, type GoogleScope } from "@/lib/integrations/google";

/** Starts Google sign in for Gmail or Google Calendar, for the signed in workspace. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));

  const scope = req.nextUrl.searchParams.get("scope");
  if (scope !== "gmail" && scope !== "calendar") {
    return NextResponse.json({ error: "scope must be gmail or calendar" }, { status: 400 });
  }
  if (!toolAllowed(session.workspace, scope === "gmail" ? "gmail" : "google_calendar")) {
    return NextResponse.redirect(new URL("/app/tools?error=plan_locked", req.url));
  }
  if (!hasGoogleOAuth()) {
    return NextResponse.redirect(new URL("/app/tools?error=google_not_configured", req.url));
  }
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(googleAuthUrl(scope as GoogleScope, state));
  // The state is tied to this workspace so the callback cannot connect tools to another one.
  res.cookies.set("google_oauth", `${state}.${scope}.${session.workspace.id}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/api/connect/google",
    maxAge: 600,
  });
  return res;
}
