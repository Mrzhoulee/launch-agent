"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { AccountError, acceptInvite, authenticate, changePassword, defaultWorkspaceFor, signUp } from "@/lib/accounts";
import { requireWorkspace, signIn, signOut, switchWorkspace } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { alertSignup } from "@/lib/owner-alerts";
import { recordSignupReferral, REF_COOKIE } from "@/lib/referrals";
import { SIGNUP_COOKIE } from "@/lib/x-pixel";
import type { FormState } from "./types";

export async function signUpAction(_prev: FormState, form: FormData): Promise<FormState> {
  const text = (key: string) => String(form.get(key) ?? "");
  const values = { name: text("name").trim(), email: text("email").trim(), company: text("company").trim() };
  const inviteToken = text("invite") || undefined;
  try {
    const db = await getDb();
    const { user, workspace } = await signUp(db, {
      ...values,
      password: text("password"),
      timezone: text("timezone"),
      inviteToken,
    });
    await signIn(db, user.id, workspace.id);
    // Runs after the response, so a slow Slack never holds up a signup.
    after(() => alertSignup(db, { user, workspace, team: Boolean(inviteToken) }));
    const jar = await cookies();
    // Someone's invite link: link the new workspace to them and give the welcome bonus.
    if (!inviteToken) {
      const code = jar.get(REF_COOKIE)?.value;
      if (code) {
        await recordSignupReferral(db, workspace, code).catch((err) => console.error("Invite signup failed", err));
        jar.delete(REF_COOKIE);
      }
    }
    // Read once in the app by XSignupEvent, which reports the sign up to the X Pixel.
    jar.set(SIGNUP_COOKIE, "1", { path: "/", maxAge: 600, sameSite: "lax" });
  } catch (err) {
    if (err instanceof AccountError) return { error: err.message, values };
    throw err;
  }
  // A new workspace starts on its first launch. People joining a team go to the team's queue.
  redirect(inviteToken ? "/app" : "/app/launches/new");
}

export async function signInAction(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim();
  const invite = String(form.get("invite") ?? "");
  try {
    const db = await getDb();
    const user = await authenticate(db, email, String(form.get("password") ?? ""));
    const workspace = invite ? await acceptInvite(db, invite, user) : await defaultWorkspaceFor(db, user.id);
    if (!workspace) return { error: "This account has no workspace yet.", values: { email } };
    await signIn(db, user.id, workspace.id);
  } catch (err) {
    if (err instanceof AccountError) return { error: err.message, values: { email } };
    throw err;
  }
  redirect("/app");
}

export async function signOutAction(): Promise<void> {
  await signOut();
  redirect("/");
}

export async function switchWorkspaceAction(workspaceId: string): Promise<void> {
  await switchWorkspace(workspaceId);
  redirect("/app");
}

/** For people already signed in who open an invite link. */
export async function joinWorkspaceAction(token: string): Promise<{ error?: string }> {
  const { db, user } = await requireWorkspace();
  try {
    const workspace = await acceptInvite(db, token, user);
    await switchWorkspace(workspace.id);
  } catch (err) {
    if (err instanceof AccountError) return { error: err.message };
    throw err;
  }
  redirect("/app");
}

export async function changePasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const { db, user, workspace } = await requireWorkspace();
  try {
    await changePassword(db, user, String(form.get("current") ?? ""), String(form.get("next") ?? ""));
    // Changing the password signs out every session, so start a fresh one here.
    await signIn(db, user.id, workspace.id);
  } catch (err) {
    if (err instanceof AccountError) return { error: err.message };
    throw err;
  }
  return { saved: true, message: "Password changed. Other devices were signed out." };
}
