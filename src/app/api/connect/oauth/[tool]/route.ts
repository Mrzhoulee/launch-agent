import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { toolAllowed } from "@/lib/billing/usage";
import { isSignInTool, signInReady, signInStart } from "@/lib/integrations/oauth";

/** Sends the person to the tool's own website to sign in and approve Ignita. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (!isSignInTool(tool)) return NextResponse.redirect(new URL("/app/tools", req.url));
  if (!toolAllowed(session.workspace, tool)) return NextResponse.redirect(new URL("/app/tools?error=plan_locked", req.url));
  if (!signInReady(tool)) return NextResponse.redirect(new URL(`/app/tools?error=signin_not_configured&tool=${tool}`, req.url));

  const { url, state, verifier } = signInStart(tool);
  const res = NextResponse.redirect(url);
  // Ties the reply to this browser, this workspace and this attempt.
  res.cookies.set(`oauth_${tool}`, `${state}.${verifier}.${session.workspace.id}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: `/api/connect/oauth/${tool}`,
    maxAge: 600,
  });
  return res;
}
