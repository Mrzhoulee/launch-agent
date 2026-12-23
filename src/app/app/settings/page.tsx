import type { Metadata } from "next";
import { ALERT_CHANNELS } from "@/lib/agent/alerts";
import { requireWorkspace } from "@/lib/auth/session";
import { CATALOG } from "@/lib/integrations/catalog";
import { isConnected, listConnections } from "@/lib/store";
import { PasswordForm, SettingsForm } from "@/components/settings-form";
import { SupportLink } from "@/components/support-link";
import { PauseToggle } from "@/components/workspace-switcher";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { db, workspace } = await requireWorkspace();
  const connections = await listConnections(db, workspace.id);
  const all = Intl.supportedValuesOf("timeZone");
  const zones = all.includes(workspace.timezone) ? all : [workspace.timezone, ...all];
  const alertOptions = ALERT_CHANNELS.filter((id) => isConnected(connections.get(id))).map((id) => ({ id, name: CATALOG[id].name }));

  return (
    <div className="max-w-[820px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Settings</h1>

      <section className="mt-8 flex flex-col gap-4 rounded-[10px] border border-rule bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[15px] font-semibold">{workspace.paused ? "The agent is paused" : "The agent is on"}</p>
          <p className="text-[14px] text-slate">
            {workspace.paused ? "Nothing is drafted or sent until you resume." : "Pausing stops every draft and send right away, across all launches."}
          </p>
        </div>
        <PauseToggle paused={workspace.paused} />
      </section>

      <div className="mt-10">
        <SettingsForm
          zones={zones}
          alertOptions={alertOptions}
          settings={{
            name: workspace.name,
            timezone: workspace.timezone,
            lookaheadHours: workspace.lookaheadHours,
            quietStart: workspace.quietStart,
            quietEnd: workspace.quietEnd,
            senderName: workspace.senderName,
            voice: workspace.voice,
            bannedWords: workspace.bannedWords,
            alertChannel: workspace.alertChannel,
          }}
        />
        {alertOptions.length === 0 ? (
          <p className="mt-3 text-[13px] text-slate">Connect Slack, Teams, Discord or Telegram on the Tools page to get alerts when drafts are waiting.</p>
        ) : null}
      </div>

      <section className="mt-14">
        <h2 className="text-[18px] font-semibold">Your password</h2>
        <div className="mt-3">
          <PasswordForm />
        </div>
      </section>

      <section className="mt-14">
        <h2 className="text-[18px] font-semibold">Support</h2>
        <p className="mt-2 text-[15px] text-slate">
          Questions or something not working? Email <SupportLink className="font-semibold text-ink" />.
        </p>
      </section>
    </div>
  );
}
