import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { toolAllowed } from "@/lib/billing/usage";
import { hasGoogleOAuth } from "@/lib/config";
import { GOOGLE_TOOL, googleAuthUrl, isGoogleScope } from "@/lib/integrations/google";

/** Starts Google sign in for Gmail, Calendar, Sheets or Analytics, for the signed in workspace. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));

  const scope = req.nextUrl.searchParams.get("scope");
  if (!isGoogleScope(scope)) {
    return NextResponse.json({ error: "scope must be gmail, calendar, sheets or analytics" }, { status: 400 });
  }
  if (!toolAllowed(session.workspace, GOOGLE_TOOL[scope])) {
    return NextResponse.redirect(new URL("/app/tools?error=plan_locked", req.url));
  }
  if (!hasGoogleOAuth()) {
    return NextResponse.redirect(new URL("/app/tools?error=google_not_configured", req.url));
  }
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(googleAuthUrl(scope, state));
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
