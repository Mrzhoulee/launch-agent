import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { toolAllowed } from "@/lib/billing/usage";
import { workspaces } from "@/lib/db/schema";
import { CATALOG } from "@/lib/integrations/catalog";
import { isSignInTool, signInFinish, SignInProblem } from "@/lib/integrations/oauth";
import { linkPerson } from "@/lib/slack/people";
import { logActivity, upsertConnection } from "@/lib/store";

/** Finishes sign in on the tool's website and stores the encrypted result on the signed in workspace. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (!isSignInTool(tool)) return NextResponse.redirect(new URL("/app/tools", req.url));

  const done = (query: string) => {
    const res = NextResponse.redirect(new URL(`/app/tools?${query}`, req.url));
    res.cookies.delete({ name: `oauth_${tool}`, path: `/api/connect/oauth/${tool}` });
    return res;
  };

  const q = req.nextUrl.searchParams;
  if (q.get("error")) return done(`error=signin_denied&tool=${tool}`);

  const [expected, verifier, workspaceId] = (req.cookies.get(`oauth_${tool}`)?.value ?? "").split(".");
  const code = q.get("code");
  if (!expected || !verifier || !code || !safeEqual(expected, q.get("state") ?? "") || workspaceId !== session.workspace.id) {
    return done(`error=signin_state&tool=${tool}`);
  }
  if (!toolAllowed(session.workspace, tool)) return done("error=plan_locked");

  try {
    const { secrets, label, slackId } = await signInFinish(tool, code, verifier);
    const { db, workspace, user } = session;
    await upsertConnection(db, { workspaceId: workspace.id, integrationId: tool, secrets, label, connected: true });
    if (tool === "slack") {
      // Signing in is all it takes: whoever did it can approve from Slack, and new drafts go there unless another chat tool was picked.
      if (slackId) await linkPerson(db, { workspaceId: workspace.id, slackId, userId: user.id });
      await db.update(workspaces).set({ alertChannel: "slack" }).where(and(eq(workspaces.id, workspace.id), isNull(workspaces.alertChannel)));
    }
    await logActivity(db, { workspaceId: workspace.id, userId: user.id, level: "success", message: `${user.name} signed in to ${CATALOG[tool].name}${label ? ` as ${label}` : ""}.` });
    return done(`connected=${tool}`);
  } catch (err) {
    console.error(`${tool} sign in failed`, err);
    return done(`error=${err instanceof SignInProblem ? err.code : "signin_failed"}&tool=${tool}`);
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
