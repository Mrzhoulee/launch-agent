import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { notOnTeam, readLinkToken, SIGN_IN_FIRST, teamForLink } from "@/lib/slack/people";
import { AuthShell } from "@/components/auth-shell";
import { SlackLinkButton } from "@/components/slack-link-button";

export const metadata: Metadata = { title: "Approve from Slack", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Where the private link in Slack goes: a teammate confirms that the Slack person is them. */
export default async function SlackLinkPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const who = readLinkToken(token);
  const session = await getSession();
  if (who && !session) {
    return (
      <AuthShell title="Sign in first" lead={SIGN_IN_FIRST}>
        <Link href="/login" className="btn btn-ink py-2.5">
          Sign in
        </Link>
      </AuthShell>
    );
  }
  const team = who && session ? await teamForLink(session.db, who.workspaceId, session.user.id) : null;
  if (!who || !session || !team) {
    return (
      <AuthShell title="This link has expired" lead="Press the button in Slack again for a new one.">
        <Link href="/app" className="btn btn-quiet py-2.5">
          Open Ignita
        </Link>
      </AuthShell>
    );
  }
  if (!team.onTeam) {
    return (
      <AuthShell title={`Join ${team.name} first`} lead={notOnTeam(team)}>
        <p className="text-[15px] text-muted">You are signed in as {session.user.email}.</p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Approve from Slack">
      <SlackLinkButton token={token} question={`Is ${who.slackName ? `@${who.slackName}` : "this"} your own Slack account?`}>
        If you say yes, anything approved or denied from that Slack account for {team.name} counts as you, {session.user.name}. If someone else sent you
        this link, close this page.
      </SlackLinkButton>
    </AuthShell>
  );
}
