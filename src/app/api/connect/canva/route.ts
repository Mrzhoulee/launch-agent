import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { toolAllowed } from "@/lib/billing/usage";
import { hasCanvaOAuth } from "@/lib/config";
import { canvaAuthUrl, pkcePair } from "@/lib/integrations/canva";

/** Starts Canva sign in with PKCE for the signed in workspace. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (!toolAllowed(session.workspace, "canva")) return NextResponse.redirect(new URL("/app/tools?error=plan_locked", req.url));
  if (!hasCanvaOAuth()) return NextResponse.redirect(new URL("/app/tools?error=canva_not_configured", req.url));
  const state = randomBytes(24).toString("base64url");
  const { verifier, challenge } = pkcePair();
  const res = NextResponse.redirect(canvaAuthUrl(state, challenge));
  res.cookies.set("canva_oauth", `${state}.${verifier}.${session.workspace.id}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/api/connect/canva",
    maxAge: 600,
  });
  return res;
}
