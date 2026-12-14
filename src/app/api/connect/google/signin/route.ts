import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { hasGoogleOAuth } from "@/lib/config";
import { GOOGLE_SIGNIN_COOKIE, googleSignInUrl } from "@/lib/integrations/google";

/** Starts Sign in with Google. The callback either signs in the account with that email or creates one. */
export function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const invite = (params.get("invite") ?? "").replace(/[^A-Za-z0-9_-]/g, "");
  if (!hasGoogleOAuth()) {
    return NextResponse.redirect(new URL(`/login?error=google${invite ? `&invite=${invite}` : ""}`, req.url));
  }
  const timezone = (params.get("tz") ?? "").slice(0, 64);
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(googleSignInUrl(state));
  res.cookies.set(GOOGLE_SIGNIN_COOKIE, [state, encodeURIComponent(timezone), invite].join("."), {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/api/connect/google",
    maxAge: 600,
  });
  return res;
}
