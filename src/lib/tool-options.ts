import type { ToolOption } from "@/components/launch-form";
import { toolAllowed } from "@/lib/billing/usage";
import { isDemoMode } from "@/lib/config";
import type { Db } from "@/lib/db";
import type { Workspace } from "@/lib/db/schema";
import { CATALOG, isChannel, PUBLISHER_CHANNELS, sortByCategory } from "@/lib/integrations/catalog";
import { toolLive } from "@/lib/integrations/live";
import { publisherFor } from "@/lib/integrations/publishers";
import { isConnected, listConnections } from "@/lib/store";
import { INTEGRATION_IDS } from "@/lib/types";

/** Every tool a launch can use, with how it stands for this workspace: connected, locked, or posted by hand. */
export async function loadToolOptions(db: Db, workspace: Workspace): Promise<ToolOption[]> {
  const connections = await listConnections(db, workspace.id);
  const demo = isDemoMode();
  const publisher = publisherFor(workspace, connections);
  const usable = INTEGRATION_IDS.filter((id) => isChannel(id) && (toolLive(id) || isConnected(connections.get(id))));
  return sortByCategory(usable).map((id) => {
    const meta = CATALOG[id];
    const locked = !toolAllowed(workspace, id);
    const via = !isConnected(connections.get(id)) && PUBLISHER_CHANNELS.includes(id) ? publisher : null;
    const connected = isConnected(connections.get(id)) || via !== null;
    const handoff = meta.connect.type === "handoff";
    return {
      id,
      name: meta.name,
      category: meta.category,
      locked,
      status: locked
        ? "On Starter and up"
        : via
          ? `Posted for you by ${CATALOG[via].name}`
          : connected
            ? "Connected"
            : handoff && PUBLISHER_CHANNELS.includes(id)
              ? "You post it yourself until Buffer or Postiz is connected"
              : handoff
                ? "You post it yourself, Claude fills it in"
                : demo
                  ? "Simulated until connected"
                  : "Not connected",
      checked: !locked && (connected || (handoff && ["x", "linkedin", "product_hunt"].includes(id))),
      needsConnect: !locked && !connected && !handoff,
    };
  });
}
