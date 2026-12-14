import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readInvite } from "@/lib/accounts";
import { getSession } from "@/lib/auth/session";
import { hasGoogleOAuth } from "@/lib/config";
import { getDb } from "@/lib/db";
import { findReferrer, REF_COOKIE, WELCOME_BONUS } from "@/lib/referrals";
import { AuthShell } from "@/components/auth-shell";
import { SignUpForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Create your workspace" };
export const dynamic = "force-dynamic";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite } = await searchParams;
  if (!invite && (await getSession())) redirect("/app");
  const db = await getDb();
  const found = invite ? await readInvite(db, invite) : null;
  const referrer = found ? null : await findReferrer(db, (await cookies()).get(REF_COOKIE)?.value);
  const lead = found
    ? "Create your account to join your team."
    : referrer
      ? `${referrer.name} invited you. Sign up and get ${WELCOME_BONUS} extra Claude actions to plan and run your launch.`
      : "Connect your tools, tell Claude about your product, and it handles the rest.";
  return (
    <AuthShell title={found ? `Join ${found.workspace.name}` : "Create your workspace"} lead={lead} steps={!found}>
      <SignUpForm invite={found ? invite : undefined} workspaceName={found?.workspace.name} google={hasGoogleOAuth()} />
    </AuthShell>
  );
}
