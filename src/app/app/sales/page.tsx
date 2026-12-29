import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth/session";
import { actions, launches } from "@/lib/db/schema";
import { followUpDue, gmailReady, listProspects, ownDomain, salesStats, syncProspectReplies } from "@/lib/sales";
import { audienceLabel } from "@/lib/sales/creators";
import { saidIn } from "@/lib/sales/auto-find";
import { CHANNEL_INFO } from "@/lib/sales/score";
import { MAX_PLACES, pickPlaces, PLACE_IDS, PLACES } from "@/lib/sales/places";
import { couldAdd, searchersFor, SOURCE_NAME } from "@/lib/sales/sources";
import { targetOf } from "@/lib/sales/target";
import { formatWhen } from "@/lib/time";
import type { SalesStage } from "@/lib/types";
import { AddProspect, FindCreators, FindEmails, FindPeople, PitchPanel, ProspectCard, SendPeople, type ProspectView } from "@/components/sales";
import { toolAllowed } from "@/lib/billing/usage";
import { CATALOG } from "@/lib/integrations/catalog";
import { PEOPLE_TOOLS } from "@/lib/integrations/people";
import { isConnected, listConnections } from "@/lib/store";

export const metadata: Metadata = { title: "Sales" };
export const dynamic = "force-dynamic";

const VIEWS: { id: string; label: string; stages: SalesStage[]; empty: string }[] = [
  { id: "send", label: "To send", stages: ["draft"], empty: "Nothing waiting to send. Add someone above." },
  { id: "waiting", label: "Waiting", stages: ["sent"], empty: "Nobody is waiting on a reply." },
  { id: "talking", label: "Talking", stages: ["replied", "call"], empty: "No replies yet. They show up here, and follow ups stop on their own." },
  { id: "closed", label: "Closed", stages: ["won", "lost"], empty: "Nothing closed yet." },
];

/** "today 9:00 AM" reads better mid sentence than "Today 9:00 AM". */
function when(d: Date, tz: string, now: Date): string {
  return formatWhen(d, tz, now).replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase());
}

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show } = await searchParams;
  const { db, workspace } = await requireWorkspace();
  const tz = workspace.timezone;
  const now = new Date();

  await syncProspectReplies(db, workspace.id, now);
  const [stats, products, gmail, connections, searchers] = await Promise.all([
    salesStats(db, workspace.id, now),
    db
      .select({ id: launches.id, name: launches.name, link: launches.link, searches: launches.salesSearches, target: launches.salesTarget, pitch: launches.salesPitch })
      .from(launches)
      .where(eq(launches.workspaceId, workspace.id))
      .orderBy(desc(launches.createdAt)),
    gmailReady(db, workspace),
    listConnections(db, workspace.id),
    searchersFor(db, workspace),
  ]);
  const sendTo = PEOPLE_TOOLS.filter((id) => toolAllowed(workspace, id) && isConnected(connections.get(id))).map((id) => ({ id, name: CATALOG[id].name }));
  // Open the tab with follow ups due when there is nothing new to send.
  const fallback = stats.byStage.draft === 0 && stats.due > 0 ? VIEWS[1]! : VIEWS[0]!;
  const view = VIEWS.find((v) => v.id === show) ?? fallback;
  const rows = await listProspects(db, workspace.id, view.stages);
  const inQueue = new Set(
    (
      await db
        .select({ id: actions.prospectId })
        .from(actions)
        .where(and(eq(actions.workspaceId, workspace.id), eq(actions.status, "pending"), isNotNull(actions.prospectId)))
    ).map((r) => r.id),
  );
  const drafts = rows.filter((p) => p.stage === "draft");
  const toCheck = drafts.filter((p) => !p.emailSearch && (!p.email || p.channel === "email") && !inQueue.has(p.id)).length;
  const looking = drafts.filter((p) => p.emailSearch === "queued" || p.emailSearch === "working").length;
  const productById = new Map(products.map((p) => [p.id, p]));

  const items: ProspectView[] = rows
    .map((p) => {
      const product = p.launchId ? productById.get(p.launchId) : undefined;
      const due = followUpDue(p, now);
      const next = p.followUpsSent + 1;
      return {
        id: p.id,
        name: p.name,
        email: p.email,
        link: p.link,
        channel: p.channel,
        channelName: CHANNEL_INFO[p.channel].name,
        kind: p.kind,
        audience: p.kind === "creator" ? audienceLabel(p.followers, p.link) : "",
        stage: p.stage,
        research: p.research,
        subject: p.subject,
        message: p.message,
        followUps: p.followUps,
        followUpsSent: p.followUpsSent,
        sentLabel: p.sentAt ? `Sent ${when(p.sentAt, tz, now)}` : null,
        repliedLabel: p.repliedAt ? `Replied ${when(p.repliedAt, tz, now)}` : null,
        nextLabel:
          p.stage === "sent" && p.nextFollowUpAt
            ? due
              ? inQueue.has(p.id)
                ? `Follow up ${next} is in your Queue to approve`
                : `Follow up ${next} is due now`
              : `Follow up ${next} is due ${when(p.nextFollowUpAt, tz, now)}`
            : null,
        due,
        launchName: product?.name ?? null,
        ownDomain: product ? ownDomain(product.link) : undefined,
        gmail: p.channel === "email" && gmail,
        fromPitch: p.fromPitch,
        inQueue: inQueue.has(p.id),
        said: saidIn(p.notes),
        emailNote:
          p.stage !== "draft"
            ? ""
            : p.emailSearch === "queued" || p.emailSearch === "working"
              ? "Looking for their email."
              : p.emailSearch === "none"
                ? "No public email found."
                : p.emailSearch === "skip"
                  ? "A private person. Answer where they posted. Ignita does not look for their email."
                  : "",
      };
    })
    // Due follow ups first, so nothing slips.
    .sort((a, b) => Number(b.due) - Number(a.due));

  const tiles = [
    { label: "Contacted", value: String(stats.contacted) },
    { label: "Replied", value: String(stats.replied) },
    { label: "Reply rate", value: stats.replyRate == null ? "None yet" : `${stats.replyRate}%` },
    { label: "Calls", value: String(stats.calls) },
    { label: "Customers", value: String(stats.customers) },
  ];
  const counts: Record<string, number> = {
    send: stats.byStage.draft,
    waiting: stats.byStage.sent,
    talking: stats.byStage.replied + stats.byStage.call,
    closed: stats.byStage.won + stats.byStage.lost,
  };

  return (
    <div className="max-w-[920px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Sales</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        Add someone you want to talk to. Claude reads their site, checks they are a real fit, and writes a first message about them instead of you. After 3
        and 7 days the follow up lands in your Queue to approve, and it stops when they reply. DM follow ups wait here for you to send.
      </p>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-[10px] border border-rule bg-white px-4 py-3">
            <dt className="text-[13px] text-slate">{t.label}</dt>
            <dd className="num mt-1 text-[22px] font-semibold">{t.value}</dd>
          </div>
        ))}
      </dl>
      {stats.contacted > 0 ? (
        <p className="mt-3 text-[14px] text-slate">
          <Link href="/app/success" className="font-medium text-ink underline underline-offset-4">
            See what gets replies and what to change
          </Link>
        </p>
      ) : null}

      <div className="mt-8">
        {products.length === 0 ? (
          <div className="rounded-[10px] border border-rule bg-white px-4 py-4 text-[15px]">
            First tell Ignita what you sell.{" "}
            <Link href="/app/launches/new" className="font-medium underline underline-offset-4">
              Add your product
            </Link>{" "}
            and come back here.
          </div>
        ) : (
          <AddProspect products={products.map((p) => ({ id: p.id, name: p.name, hasPitch: Boolean(p.pitch) }))} gmail={gmail} />
        )}
      </div>

      {products.length ? (
        <div className="mt-4">
          <PitchPanel products={products.map((p) => ({ id: p.id, name: p.name, pitch: p.pitch ?? "" }))} />
        </div>
      ) : null}

      {products.length ? (
        <div className="mt-4">
          <FindPeople
            products={products.map((p) => {
              const { looking, who } = targetOf(p.target);
              return { id: p.id, name: p.name, searches: p.searches ?? [], looking, who };
            })}
            reads={searchers.map((s) => SOURCE_NAME[s.source])}
            places={PLACE_IDS.filter((p) => pickPlaces([p], "people", searchers.map((s) => s.source)).includes(p)).map((p) => PLACES[p].name)}
            placesPerRun={MAX_PLACES}
            couldAdd={couldAdd(searchers).map((s) => SOURCE_NAME[s])}
          />
        </div>
      ) : null}

      {products.length ? (
        <div className="mt-4">
          <FindCreators products={products.map((p) => ({ id: p.id, name: p.name }))} />
        </div>
      ) : null}

      {products.length && sendTo.length ? (
        <div className="mt-4">
          <SendPeople tools={sendTo} />
        </div>
      ) : null}

      <nav aria-label="Sales views" className="mt-10 flex gap-1 overflow-x-auto border-b border-rule">
        {VIEWS.map((v) => (
          <Link
            key={v.id}
            href={v.id === "send" ? "/app/sales?show=send" : `/app/sales?show=${v.id}`}
            aria-current={v.id === view.id ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-[14px] whitespace-nowrap ${v.id === view.id ? "border-ink font-semibold text-ink" : "border-transparent text-slate hover:text-ink"}`}
          >
            {v.label}
            <span className="num ml-1.5 text-[12px] text-slate">{counts[v.id]}</span>
            {v.id === "waiting" && stats.due > 0 ? <span className="num ml-1.5 rounded-full bg-dawn px-1.5 text-[12px] font-semibold text-night">{stats.due} due</span> : null}
          </Link>
        ))}
      </nav>

      {view.id === "send" ? <FindEmails toCheck={toCheck} looking={looking} /> : null}

      <ul className="mt-4">
        {items.length === 0 ? (
          <li className="py-6 text-[15px] text-slate">{view.empty}</li>
        ) : (
          items.map((p) => <ProspectCard key={`${p.id}-${p.stage}-${p.followUpsSent}`} p={p} />)
        )}
      </ul>
    </div>
  );
}
