"use client";

import { useState, useTransition } from "react";
import { createInviteAction, removeMemberAction, revokeInviteAction } from "@/app/actions/workspace";

export type MemberView = { id: string; name: string; email: string; role: "owner" | "member"; joined: string };
export type InviteView = { id: string; role: "owner" | "member"; expires: string };

export function TeamPanel({ members, invites, me, isOwner }: { members: MemberView[]; invites: InviteView[]; me: string; isOwner: boolean }) {
  const [busy, start] = useTransition();
  const [role, setRole] = useState<"member" | "owner">("member");
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-12">
      <section>
        <h2 className="text-[18px] font-semibold">People</h2>
        <ul className="mt-3">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-rule py-3">
              <div>
                <p className="text-[15px] font-medium">
                  {m.name}
                  {m.id === me ? <span className="ml-2 text-[13px] font-normal text-slate">You</span> : null}
                </p>
                <p className="text-[14px] text-slate">
                  {m.email}. {m.role === "owner" ? "Owner" : "Member"} since {m.joined}
                </p>
              </div>
              {isOwner && m.id !== me ? (
                <button
                  type="button"
                  className="btn btn-text text-stop"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Remove ${m.name} from this workspace?`))
                      start(async () => {
                        const res = await removeMemberAction(m.id);
                        setError(res.error ?? null);
                      });
                  }}
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {isOwner ? (
        <section>
          <h2 className="text-[18px] font-semibold">Invite someone</h2>
          <p className="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-slate">
            Create a link and send it to a teammate. It works once and expires in 7 days. Members can review and approve. Owners
            can also manage people and tools.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select className="field w-auto" value={role} onChange={(e) => setRole(e.target.value as "member" | "owner")} aria-label="Role">
              <option value="member">Member</option>
              <option value="owner">Owner</option>
            </select>
            <button
              type="button"
              className="btn btn-ink"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  const res = await createInviteAction(role);
                  setError(res.error ?? null);
                  setLink(res.link ?? null);
                  setCopied(false);
                })
              }
            >
              Create invite link
            </button>
          </div>
          {link ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input readOnly className="field num max-w-xl text-[13px]" value={link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
              <button
                type="button"
                className="btn btn-quiet"
                onClick={async () => {
                  await navigator.clipboard.writeText(link).catch(() => undefined);
                  setCopied(true);
                }}
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          ) : null}
          {invites.length ? (
            <ul className="mt-5">
              {invites.map((i) => (
                <li key={i.id} className="flex items-center justify-between border-t border-rule py-2 text-[14px]">
                  <span className="text-slate">
                    Open {i.role} invite, expires {i.expires}
                  </span>
                  <button type="button" className="btn btn-text" disabled={busy} onClick={() => start(async () => void (await revokeInviteAction(i.id)))}>
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {error ? <p className="text-[14px] text-stop">{error}</p> : null}
    </div>
  );
}
