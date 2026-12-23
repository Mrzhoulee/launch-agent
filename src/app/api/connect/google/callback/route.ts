import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { after, NextResponse, type NextRequest } from "next/server";
import { AccountError, signInWithGoogle } from "@/lib/accounts";
import { getSession, signIn } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { exchangeGoogleCode, exchangeGoogleSignIn, GOOGLE_SIGNIN_COOKIE } from "@/lib/integrations/google";
import { alertSignup } from "@/lib/owner-alerts";
import { recordSignupReferral, REF_COOKIE } from "@/lib/referrals";
import { logActivity, upsertConnection } from "@/lib/store";
import { SIGNUP_COOKIE } from "@/lib/x-pixel";

/** Google sends people back here after Sign in with Google, or after connecting Gmail or Google Calendar. */
export async function GET(req: NextRequest) {
  const [signinState, timezone, invite] = (req.cookies.get(GOOGLE_SIGNIN_COOKIE)?.value ?? "").split(".");
  if (signinState && safeEqual(signinState, req.nextUrl.searchParams.get("state") ?? "")) {
    return finishSignIn(req, decodeURIComponent(timezone ?? ""), invite || undefined);
  }
  return finishConnect(req);
}

/** Signs in the account with the Google email, or creates one, then opens the app. */
async function finishSignIn(req: NextRequest, timezone: string, inviteToken: string | undefined) {
  const failed = () => {
    const res = NextResponse.redirect(new URL(`/login?error=google${inviteToken ? `&invite=${inviteToken}` : ""}`, req.url));
    res.cookies.delete({ name: GOOGLE_SIGNIN_COOKIE, path: "/api/connect/google" });
    return res;
  };
  const code = req.nextUrl.searchParams.get("code");
  if (req.nextUrl.searchParams.get("error") || !code) return failed();
  let next = "/app";

  try {
    const { email, verified } = await exchangeGoogleSignIn(code);
    if (!email || !verified) return failed();
    const db = await getDb();
    const { user, workspace, created } = await signInWithGoogle(db, { email, timezone, inviteToken });
    await signIn(db, user.id, workspace.id);
    // A new workspace starts on its first launch. People joining a team go to the team's queue.
    if (created && !inviteToken) next = "/app/launches/new";
    if (created) {
      // Runs after the response, so a slow Slack never holds up a signup.
      after(() => alertSignup(db, { user, workspace, google: true, team: Boolean(inviteToken) }));
      const jar = await cookies();
      // Someone's invite link: link the new workspace to them and give the welcome bonus.
      const ref = jar.get(REF_COOKIE)?.value;
      if (ref && !inviteToken) {
        await recordSignupReferral(db, workspace, ref).catch((err) => console.error("Invite signup failed", err));
        jar.delete(REF_COOKIE);
      }
      // Read once in the app by XSignupEvent, which reports the sign up to the X Pixel.
      jar.set(SIGNUP_COOKIE, "1", { path: "/", maxAge: 600, sameSite: "lax" });
    }
  } catch (err) {
    if (!(err instanceof AccountError)) console.error("Google sign in failed", err);
    return failed();
  }
  const res = NextResponse.redirect(new URL(next, req.url));
  res.cookies.delete({ name: GOOGLE_SIGNIN_COOKIE, path: "/api/connect/google" });
  return res;
}

/** Finishes connecting Gmail or Google Calendar and stores the encrypted tokens on the signed in workspace. */
async function finishConnect(req: NextRequest) {
  const done = (query: string) => {
    const res = NextResponse.redirect(new URL(`/app/tools?${query}`, req.url));
    res.cookies.delete({ name: "google_oauth", path: "/api/connect/google" });
    return res;
  };

  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));

  const params = req.nextUrl.searchParams;
  if (params.get("error")) return done("error=google_denied");

  const [expected, scope, workspaceId] = (req.cookies.get("google_oauth")?.value ?? "").split(".");
  const state = params.get("state") ?? "";
  const code = params.get("code");
  if (
    !expected ||
    !code ||
    !safeEqual(expected, state) ||
    (scope !== "gmail" && scope !== "calendar") ||
    workspaceId !== session.workspace.id
  ) {
    return done("error=google_state");
  }

  try {
    const { secrets, email } = await exchangeGoogleCode(code);
    const integrationId = scope === "gmail" ? "gmail" : "google_calendar";
    const { db, workspace } = session;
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
