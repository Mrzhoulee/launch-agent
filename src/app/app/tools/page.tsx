import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth/session";
import { hasCanvaOAuth, hasEncryptionKey, hasGoogleOAuth, isDemoMode } from "@/lib/config";
import { canvaRedirectUri } from "@/lib/integrations/canva";
import { CATALOG, CATEGORY_ORDER, type Category } from "@/lib/integrations/catalog";
import { googleRedirectUri } from "@/lib/integrations/google";
import { isConnected, listConnections } from "@/lib/store";
import { INTEGRATION_IDS } from "@/lib/types";
import { ConnectionRow, type ConnectionView } from "@/components/connection-row";

export const metadata: Metadata = { title: "Tools" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  google_not_configured: "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the server to connect Google.",
  google_denied: "Google access was not granted, so nothing was connected.",
  google_state: "That sign in link expired. Start again from this page.",
  google_exchange: "Google sign in did not finish. Check the server log and try again.",
  canva_not_configured: "Add CANVA_CLIENT_ID and CANVA_CLIENT_SECRET to the server to connect Canva.",
  canva_denied: "Canva access was not granted, so nothing was connected.",
  canva_state: "That Canva sign in link expired. Start again from this page.",
  canva_exchange: "Canva sign in did not finish. Check the server log and try again.",
};

const DIRECT = new Set(["gmail", "resend", "google_calendar", "slack", "teams", "discord", "telegram", "bluesky", "devto", "mailchimp", "postiz"]);

export default async function ToolsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const { db, workspace } = await requireWorkspace();
  const connections = await listConnections(db, workspace.id);
  const demo = isDemoMode();

  const rows: ConnectionView[] = INTEGRATION_IDS.map((id) => {
    const meta = CATALOG[id];
    const conn = connections.get(id);
    return {
      id,
      name: meta.name,
      category: meta.category,
      role: meta.role,
      does: meta.does,
      method: meta.connect.type,
      fields: meta.connect.type === "fields" ? meta.connect.fields : [],
      handoffNote: meta.connect.type === "handoff" ? meta.connect.note : undefined,
      googleScope: meta.connect.type === "google" ? meta.connect.scope : undefined,
      oauthReady: meta.connect.type === "google" ? hasGoogleOAuth() : meta.connect.type === "canva" ? hasCanvaOAuth() : true,
      connected: isConnected(conn),
      label: conn?.label ?? null,
      trust: conn?.trust ?? "ask",
      demo,
      direct: DIRECT.has(id),
    };
  });

  const byCategory = new Map<Category, ConnectionView[]>();
  for (const r of rows) byCategory.set(r.category as Category, [...(byCategory.get(r.category as Category) ?? []), r]);
  const connectedCount = rows.filter((r) => r.connected).length;
  const notice = query.error ? NOTICES[query.error] : null;
  const justConnected = query.connected ? CATALOG[query.connected as keyof typeof CATALOG]?.name : null;

  return (
    <div className="max-w-[920px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Tools</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">
        Connect the tools you launch with and Claude manages the work across all of them. {rows.length} tools, {connectedCount} connected. For
        each one, choose whether Claude asks first or sends on its own once a draft is ready.
      </p>

      {!hasEncryptionKey() ? (
        <p role="alert" className="mt-5 rounded-md border border-stop/30 bg-stop/5 px-4 py-3 text-[15px] text-stop">
          Set ENCRYPTION_KEY on the server before connecting tools. Generate one with: openssl rand -hex 32
        </p>
      ) : null}
      {notice ? <p role="alert" className="mt-5 rounded-md border border-stop/30 bg-stop/5 px-4 py-3 text-[15px] text-stop">{notice}</p> : null}
      {justConnected ? <p role="status" className="mt-5 rounded-md border border-go/30 bg-go/5 px-4 py-3 text-[15px] text-go">{justConnected} is connected.</p> : null}

      {CATEGORY_ORDER.filter((c) => byCategory.has(c)).map((category) => (
        <section key={category} className="mt-10">
          <h2 className="text-[13px] font-semibold text-slate">{category}</h2>
          <ul className="mt-1">
            {byCategory.get(category)!.map((row) => (
              <ConnectionRow key={row.id} tool={row} />
            ))}
          </ul>
        </section>
      ))}

      <section className="mt-12 max-w-[68ch] space-y-2 text-[13px] leading-relaxed text-slate">
        {!hasGoogleOAuth() ? (
          <p>
            Gmail and Google Calendar: create an OAuth client in Google Cloud, add <code className="rounded bg-white px-1 py-0.5 text-ink">{googleRedirectUri()}</code> as a
            redirect URI, enable the Gmail and Calendar APIs, and set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
          </p>
        ) : null}
        {!hasCanvaOAuth() ? (
          <p>
            Canva: create an integration in the Canva Developer Portal, add <code className="rounded bg-white px-1 py-0.5 text-ink">{canvaRedirectUri()}</code> as a redirect URL,
            turn on the design and asset scopes, and set CANVA_CLIENT_ID and CANVA_CLIENT_SECRET.
          </p>
        ) : null}
        <p>Every key and token is encrypted before it is stored and never sent back to the browser.</p>
      </section>
    </div>
  );
}
