import type { Metadata } from "next";
import { listMembers, listOpenInvites } from "@/lib/accounts";
import { requireWorkspace } from "@/lib/auth/session";
import { formatDay, localDate } from "@/lib/time";
import { TeamPanel } from "@/components/team-panel";

export const metadata: Metadata = { title: "Team" };
export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const { db, workspace, user, role } = await requireWorkspace();
  const [members, invites] = await Promise.all([listMembers(db, workspace.id), listOpenInvites(db, workspace.id)]);
  const day = (d: Date) => formatDay(localDate(d, workspace.timezone), { weekday: false });
  return (
    <div className="max-w-[860px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Team</h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
        Everyone in {workspace.name} shares the same launches, queue and tools. The activity log shows who approved what.
      </p>
      <div className="mt-8">
        <TeamPanel
          me={user.id}
          isOwner={role === "owner"}
          members={members.map((m) => ({ id: m.id, name: m.name, email: m.email, role: m.role, joined: day(m.joinedAt) }))}
          invites={invites.map((i) => ({ id: i.id, role: i.role, expires: day(i.expiresAt) }))}
        />
      </div>
    </div>
  );
}
