import { getDb } from "@/lib/db";
import { hasClaude, isDemoMode } from "@/lib/config";
import { CATALOG, CATEGORY_ORDER } from "@/lib/integrations/catalog";
import { getWorkspace, isConnected, listConnections } from "@/lib/store";
import { addDays, localDate } from "@/lib/time";
import { INTEGRATION_IDS } from "@/lib/types";
import { LaunchForm, type ToolOption } from "@/components/launch-form";

export const dynamic = "force-dynamic";

export default async function NewLaunchPage() {
  const db = await getDb();
  const workspace = await getWorkspace(db);
  const connections = await listConnections(db, workspace.id);
  const demo = isDemoMode();
  const today = localDate(new Date(), workspace.timezone);

  const tools: ToolOption[] = [...INTEGRATION_IDS]
    .sort((a, b) => CATEGORY_ORDER.indexOf(CATALOG[a].category) - CATEGORY_ORDER.indexOf(CATALOG[b].category))
    .map((id) => {
      const meta = CATALOG[id];
      const connected = isConnected(connections.get(id));
      const handoff = meta.connect.type === "handoff";
      return {
        id,
        name: meta.name,
        category: meta.category,
        status: connected ? "Connected" : handoff ? "One tap publishing" : demo ? "Simulated until connected" : "Not connected",
        checked: connected || handoff || demo,
      };
    });

  return (
    <div className="max-w-[720px]">
      <h1 className="text-[30px] font-semibold tracking-tight">New launch</h1>
      <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-slate">
        Tell the agent what you are launching and when. It builds the plan now and starts drafting the night before each
        piece is due.
        {hasClaude() ? "" : " Add an Anthropic API key to plan and write with Claude. Until then it uses a starter playbook."}
      </p>
      <LaunchForm tools={tools} minDate={today} defaultDate={addDays(today, 14)} />
    </div>
  );
}
