import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { exchangeCanvaCode } from "@/lib/integrations/canva";
import { logActivity, upsertConnection } from "@/lib/store";

/** Finishes Canva sign in and stores the encrypted tokens on the signed in workspace. */
export async function GET(req: NextRequest) {
  const done = (query: string) => {
    const res = NextResponse.redirect(new URL(`/app/tools?${query}`, req.url));
    res.cookies.delete({ name: "canva_oauth", path: "/api/connect/canva" });
    return res;
  };
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));

  const params = req.nextUrl.searchParams;
  if (params.get("error")) return done("error=canva_denied");
  const [expected, verifier, workspaceId] = (req.cookies.get("canva_oauth")?.value ?? "").split(".");
  const state = params.get("state") ?? "";
  const code = params.get("code");
  if (!expected || !verifier || !code || !safeEqual(expected, state) || workspaceId !== session.workspace.id) return done("error=canva_state");

  try {
    const secrets = await exchangeCanvaCode(code, verifier);
    await upsertConnection(session.db, { workspaceId: session.workspace.id, integrationId: "canva", secrets, label: "Canva account", connected: true });
    await logActivity(session.db, { workspaceId: session.workspace.id, userId: session.user.id, level: "success", message: `${session.user.name} connected Canva.` });
    return done("connected=canva");
  } catch (err) {
    console.error("Canva connect failed", err);
    return done("error=canva_exchange");
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
