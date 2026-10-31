import type { Metadata } from "next";
import Link from "next/link";
import { readInvite } from "@/lib/accounts";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { AuthShell } from "@/components/auth-shell";
import { JoinButton } from "@/components/join-button";

export const metadata: Metadata = { title: "Join a workspace" };
export const dynamic = "force-dynamic";

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await readInvite(await getDb(), token);
  if (!found) {
    return (
      <AuthShell title="This invite has expired" lead="Invite links work once and last 7 days. Ask your teammate for a new one.">
        <Link href="/" className="btn btn-quiet">
          Go to the home page
        </Link>
      </AuthShell>
    );
  }
  const session = await getSession();
  return (
    <AuthShell title={`Join ${found.workspace.name}`} lead="You have been invited to manage launches together.">
      {session ? (
        <JoinButton token={token} label={`Join as ${session.user.name}`} />
      ) : (
        <div className="flex flex-col gap-3">
          <Link href={`/signup?invite=${token}`} className="btn btn-ink py-2.5">
            Create an account and join
          </Link>
          <Link href={`/login?invite=${token}`} className="btn btn-quiet py-2.5">
            I already have an account
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
