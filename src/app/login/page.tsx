import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { AuthShell } from "@/components/auth-shell";
import { SignInForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite } = await searchParams;
  if (!invite && (await getSession())) redirect("/app");
  return (
    <AuthShell title="Sign in" lead="Your launches kept running while you were away.">
      <SignInForm invite={invite} />
    </AuthShell>
  );
}
