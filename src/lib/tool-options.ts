import type { ToolOption } from "@/components/launch-form";
import { toolAllowed } from "@/lib/billing/usage";
import { isDemoMode } from "@/lib/config";
import type { Db } from "@/lib/db";
import type { Workspace } from "@/lib/db/schema";
import { CATALOG, isChannel, sortByCategory } from "@/lib/integrations/catalog";
import { postizCanPublish } from "@/lib/integrations/postiz";
import { isConnected, listConnections } from "@/lib/store";
import { INTEGRATION_IDS } from "@/lib/types";

/** Every tool a launch can use, with how it stands for this workspace: connected, locked, or posted by hand. */
export async function loadToolOptions(db: Db, workspace: Workspace): Promise<ToolOption[]> {
  const connections = await listConnections(db, workspace.id);
  const demo = isDemoMode();
  return sortByCategory(INTEGRATION_IDS.filter(isChannel)).map((id) => {
    const meta = CATALOG[id];
    const locked = !toolAllowed(workspace, id);
    const viaPostiz = !isConnected(connections.get(id)) && postizCanPublish(id) && isConnected(connections.get("postiz")) && toolAllowed(workspace, "postiz");
    const connected = isConnected(connections.get(id)) || viaPostiz;
    const handoff = meta.connect.type === "handoff";
    return {
      id,
      name: meta.name,
      category: meta.category,
      locked,
      status: locked
        ? "On Starter and up"
        : viaPostiz
          ? "Posted for you by Postiz"
          : connected
            ? "Connected"
            : handoff && postizCanPublish(id)
              ? "You post it yourself until Postiz is connected"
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
