import { and, desc, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth/session";
import { inboxMessages, launches } from "@/lib/db/schema";
import { REPLY_LIMIT, SOURCE_NAME, sourceStates } from "@/lib/inbox";
import { formatWhen } from "@/lib/time";
import type { InboxStatus } from "@/lib/types";
import { CheckNowButton, InboxCard, PasteBox, SourceCard } from "@/components/inbox";

export const metadata: Metadata = { title: "Inbox" };
export const dynamic = "force-dynamic";

const VIEWS: { id: string; label: string; statuses: InboxStatus[] }[] = [
  { id: "open", label: "To answer", statuses: ["new", "drafted", "needs_you", "failed"] },
  { id: "replied", label: "Answered", statuses: ["replied"] },
  { id: "skipped", label: "Skipped", statuses: ["skipped"] },
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show } = await searchParams;
  const view = VIEWS.find((v) => v.id === show) ?? VIEWS[0]!;
  const { db, workspace, role } = await requireWorkspace();
  const tz = workspace.timezone;
  const now = new Date();

  const [states, rows, names] = await Promise.all([
    sourceStates(db, workspace.id),
    db
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.workspaceId, workspace.id), inArray(inboxMessages.status, view.statuses)))
      .orderBy(desc(inboxMessages.receivedAt))
      .limit(100),
    db.select({ id: launches.id, name: launches.name }).from(launches).where(eq(launches.workspaceId, workspace.id)),
  ]);
  const launchName = new Map(names.map((l) => [l.id, l.name]));
  // Messages that need a person go first.
  const sorted = view.id === "open" ? [...rows].sort((a, b) => Number(b.status === "needs_you") - Number(a.status === "needs_you")) : rows;

  return (
    <div className="max-w-[920px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-[30px] font-semibold tracking-tight">Inbox</h1>
          <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
            Replies, questions and mentions from your connected tools. Claude writes each answer from your launch facts. Approve it, or let Claude
            reply on its own. Anything sensitive waits for you.
          </p>
        </div>
        <CheckNowButton />
      </div>

      <ul className="mt-6 grid gap-3 sm:grid-cols-3">
        {states.map((s) => (
          <SourceCard
            key={s.source}
            isOwner={role === "owner"}
            s={{
              source: s.source,
              name: SOURCE_NAME[s.source],
              connected: s.connected,
              problem: s.problem,
              autoReply: s.autoReply,
              lastChecked: s.lastCheckedAt ? formatWhen(s.lastCheckedAt, tz, now) : null,
            }}
          />
        ))}
      </ul>
      <p className="mt-2 text-[13px] text-slate">Claude checks every few minutes with your other launch work, or when you press Check for new messages.</p>

      <nav aria-label="Inbox views" className="mt-8 flex gap-1 border-b border-rule">
        {VIEWS.map((v) => (
          <Link
            key={v.id}
            href={v.id === "open" ? "/app/inbox" : `/app/inbox?show=${v.id}`}
            aria-current={v.id === view.id ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-[14px] ${v.id === view.id ? "border-ink font-semibold text-ink" : "border-transparent text-slate hover:text-ink"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>

      <ul className="mt-4">
        {sorted.length === 0 ? (
          <li className="py-6 text-[15px] text-slate">
            {view.id === "open" ? "Nothing to answer right now." : view.id === "replied" ? "No answered messages yet." : "Nothing skipped."}
          </li>
        ) : (
          sorted.map((m) => (
            <InboxCard
              key={`${m.id}-${m.status}-${m.reply.length}`}
              item={{
                id: m.id,
                source: m.source,
                platform: m.meta.kind === "manual" ? m.meta.platform : SOURCE_NAME[m.source],
                manual: m.meta.kind === "manual",
                url: m.meta.kind === "manual" ? (m.meta.url ?? null) : null,
                fromName: m.fromName,
                // Messenger only gives a number here, which means nothing to a person.
                fromAddress: m.source === "messenger" ? "" : m.fromAddress,
                subject: m.subject,
                body: m.body,
                when: formatWhen(m.receivedAt, tz, now),
                status: m.status,
                reply: m.reply,
                reason: m.reason,
                error: m.error,
                launchName: m.launchId ? (launchName.get(m.launchId) ?? null) : null,
                limit: REPLY_LIMIT[m.source],
              }}
            />
          ))
        )}
      </ul>

      <div className="mt-10">
        <PasteBox />
      </div>
    </div>
  );
}
