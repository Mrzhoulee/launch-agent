import { getDb } from "@/lib/db";
import { hasGoogleOAuth, isDemoMode } from "@/lib/config";
import { CATALOG, CATEGORY_ORDER } from "@/lib/integrations/catalog";
import { googleRedirectUri } from "@/lib/integrations/google";
import { getWorkspace, isConnected, listConnections } from "@/lib/store";
import { INTEGRATION_IDS } from "@/lib/types";
import { ConnectionRow, type ConnectionView } from "@/components/connection-row";
import { WorkspaceForm } from "@/components/workspace-form";

export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  google_not_configured: "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your environment to connect Google.",
  google_denied: "Google access was not granted, so nothing was connected.",
  google_state: "That sign in link expired. Start again from this page.",
  google_exchange: "Google sign in did not finish. Check the server log and try again.",
};

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const db = await getDb();
  const workspace = await getWorkspace(db);
  const connections = await listConnections(db, workspace.id);
  const demo = isDemoMode();
  const google = hasGoogleOAuth();

  const rows: ConnectionView[] = [...INTEGRATION_IDS]
    .sort((a, b) => CATEGORY_ORDER.indexOf(CATALOG[a].category) - CATEGORY_ORDER.indexOf(CATALOG[b].category))
    .map((id) => {
      const meta = CATALOG[id];
      const conn = connections.get(id);
      return {
        id,
        name: meta.name,
        category: meta.category,
        does: meta.does,
        method: meta.connect.type,
        handoffNote: meta.connect.type === "handoff" ? meta.connect.note : undefined,
        webhookLabel: meta.connect.type === "webhook" ? meta.connect.label : undefined,
        webhookPlaceholder: meta.connect.type === "webhook" ? meta.connect.placeholder : undefined,
        googleScope: meta.connect.type === "google" ? meta.connect.scope : undefined,
        googleReady: google,
        connected: isConnected(conn),
        label: conn?.label ?? null,
        trust: conn?.trust ?? "ask",
        demo,
      };
    });

  const allZones = Intl.supportedValuesOf("timeZone");
  const zones = allZones.includes(workspace.timezone) ? allZones : [workspace.timezone, ...allZones];

  const notice = query.error ? NOTICES[query.error] : null;
  const connected = query.connected ? CATALOG[query.connected as keyof typeof CATALOG]?.name : null;

  return (
    <div className="max-w-[880px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Tools</h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
        Connect the tools you launch with. For each one, choose whether the agent asks you first or sends on its own once a
        draft is ready.
      </p>

      {notice ? (
        <p role="alert" className="mt-5 rounded-md border border-stop/30 bg-stop/5 px-4 py-3 text-[15px] text-stop">
          {notice}
        </p>
      ) : null}
      {connected ? (
        <p role="status" className="mt-5 rounded-md border border-go/30 bg-go/5 px-4 py-3 text-[15px] text-go">
          {connected} is connected.
        </p>
      ) : null}

      <ul className="mt-8">
        {rows.map((row) => (
          <ConnectionRow key={row.id} tool={row} />
        ))}
      </ul>

      {!google ? (
        <p className="mt-4 max-w-[64ch] text-[13px] leading-relaxed text-slate">
          To connect Gmail and Google Calendar, create an OAuth client in Google Cloud, add{" "}
          <code className="rounded bg-white px-1 py-0.5 text-ink">{googleRedirectUri()}</code> as a redirect URI, and set
          GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
        </p>
      ) : null}

      <section className="mt-14" aria-labelledby="ws-heading">
        <h2 id="ws-heading" className="text-[20px] font-semibold tracking-tight">
          Workspace
        </h2>
        <WorkspaceForm name={workspace.name} timezone={workspace.timezone} nightHour={workspace.nightHour} zones={zones} />
      </section>
    </div>
  );
}
