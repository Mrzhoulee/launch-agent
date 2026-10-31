import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { hasGoogleOAuth } from "@/lib/config";
import { googleAuthUrl, type GoogleScope } from "@/lib/integrations/google";

/** Starts Google sign in for Gmail or Google Calendar. */
export async function GET(req: NextRequest) {
  const scope = req.nextUrl.searchParams.get("scope");
  if (scope !== "gmail" && scope !== "calendar") {
    return NextResponse.json({ error: "scope must be gmail or calendar" }, { status: 400 });
  }
  if (!hasGoogleOAuth()) {
    return NextResponse.redirect(new URL("/integrations?error=google_not_configured", req.url));
  }
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(googleAuthUrl(scope as GoogleScope, state));
  res.cookies.set("google_oauth", `${state}.${scope}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/api/connect/google",
    maxAge: 600,
  });
  return res;
}
