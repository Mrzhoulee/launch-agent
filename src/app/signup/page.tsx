import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readInvite } from "@/lib/accounts";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { AuthShell } from "@/components/auth-shell";
import { SignUpForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Create your workspace" };
export const dynamic = "force-dynamic";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite } = await searchParams;
  if (!invite && (await getSession())) redirect("/app");
  const found = invite ? await readInvite(await getDb(), invite) : null;
  return (
    <AuthShell
      title={found ? `Join ${found.workspace.name}` : "Create your workspace"}
      lead={found ? "Create your account to join your team." : "Connect your tools, tell Claude what you are launching, and it handles the rest."}
    >
      <SignUpForm invite={found ? invite : undefined} workspaceName={found?.workspace.name} />
    </AuthShell>
  );
}
