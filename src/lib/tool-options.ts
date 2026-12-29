import type { ToolOption } from "@/components/launch-form";
import { toolAllowed } from "@/lib/billing/usage";
import { isDemoMode } from "@/lib/config";
import type { Db } from "@/lib/db";
import type { Workspace } from "@/lib/db/schema";
import { CATALOG, isChannel, PUBLISHER_CHANNELS, sortByCategory } from "@/lib/integrations/catalog";
import { isFocus, planTools } from "@/lib/integrations/focus";
import { toolLive } from "@/lib/integrations/live";
import { publisherFor } from "@/lib/integrations/publishers";
import { toolReadiness } from "@/lib/integrations/readiness";
import { isConnected, listConnections } from "@/lib/store";
import { INTEGRATION_IDS } from "@/lib/types";

/**
 * Every tool a launch can use, with how it stands for this workspace: connected, locked, or posted by hand.
 * The focus tools come first, and the ones that are ready are ticked.
 */
export async function loadToolOptions(db: Db, workspace: Workspace): Promise<ToolOption[]> {
  const connections = await listConnections(db, workspace.id);
  const demo = isDemoMode();
  const publisher = publisherFor(workspace, connections);
  const usable = INTEGRATION_IDS.filter((id) => isChannel(id) && (toolLive(id) || isConnected(connections.get(id))));
  const plan = planTools(
    usable.filter((id) => toolAllowed(workspace, id)),
    (id) => toolReadiness(workspace, connections, id),
  );
  const ready = [...plan.focus, ...plan.extra];
  const ordered = sortByCategory(usable);
  return [...ordered.filter(isFocus), ...ordered.filter((id) => !isFocus(id))].map((id) => {
    const meta = CATALOG[id];
    const locked = !toolAllowed(workspace, id);
    const state = toolReadiness(workspace, connections, id);
    const via = !isConnected(connections.get(id)) && PUBLISHER_CHANNELS.includes(id) ? publisher : null;
    return {
      id,
      name: meta.name,
      category: meta.category,
      locked,
      status: locked
        ? "On Starter and up"
        : via
          ? `Posted for you by ${CATALOG[via].name}`
          : state === "connected"
            ? "Connected"
            : state === "one_tap"
              ? PUBLISHER_CHANNELS.includes(id)
                ? "You post it yourself until it is connected"
                : "You post it yourself, Claude fills it in"
              : state === "by_hand"
                ? "Nothing to connect. You post it, Claude fills it in"
                : demo
                  ? "Simulated until connected"
                  : "Not connected",
      focus: isFocus(id),
      state,
      ready: ready.includes(id),
      checked: isFocus(id) && ready.includes(id),
      needsConnect: !locked && (state === "off" || state === "one_tap"),
    };
  });
}

/** The tools Claude may tick in a new launch: the ones that are ready right now. */
export function readyTools(options: ToolOption[]): ToolOption["id"][] {
  return options.filter((o) => o.ready).map((o) => o.id);
}
