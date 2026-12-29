import { toolAllowed } from "../billing/usage";
import { hasCanvaOAuth, hasGoogleOAuth, templatesAllowed } from "../config";
import type { Connection, Workspace } from "../db/schema";
import { isConnected } from "../store";
import type { IntegrationId } from "../types";
import { CATALOG, isEnabled, PUBLISHER_CHANNELS } from "./catalog";
import { FEEDS, FOCUS_TOOLS, planTools, type PlanTools, type Readiness } from "./focus";
import { isSignInTool, signInOpen } from "./oauth";
import { publisherFor } from "./publishers";

/** How ready one tool is for this workspace right now. */
export function toolReadiness(workspace: Workspace, connections: Map<IntegrationId, Connection>, id: IntegrationId): Readiness {
  if (isConnected(connections.get(id))) return "connected";
  if (PUBLISHER_CHANNELS.includes(id) && publisherFor(workspace, connections)) return "connected";
  const { connect } = CATALOG[id];
  if (connect.type === "handoff") return connect.signIn || PUBLISHER_CHANNELS.includes(id) ? "one_tap" : "by_hand";
  return "off";
}

/** The plan's tools for this workspace as it is connected right now. */
export function toolsForPlan(workspace: Workspace, connections: Map<IntegrationId, Connection>, picked: IntegrationId[]): PlanTools {
  return planTools(picked, (id) => toolReadiness(workspace, connections, id), {
    canva: isConnected(connections.get("canva")),
    // Trying the app on your own computer simulates every tool, so a full plan shows with nothing connected.
    simulate: templatesAllowed(),
  });
}

/** Whether a person can connect this tool themselves on this server right now. */
function connectable(id: IntegrationId): boolean {
  const { connect } = CATALOG[id];
  if (connect.type === "canva") return hasCanvaOAuth();
  if (connect.type === "google") return hasGoogleOAuth();
  if (connect.type === "handoff" || connect.type === "signin") return isSignInTool(id) && signInOpen(id);
  return true;
}

export type FocusStatus = {
  /** Focus tools Claude writes for now. */
  on: IntegrationId[];
  /** Focus tools worth connecting, best first. */
  missing: { id: IntegrationId; locked: boolean }[];
};

/** What the Queue says about the focus tools: which ones Claude writes for, and which are worth connecting. */
export function focusStatus(workspace: Workspace, connections: Map<IntegrationId, Connection>): FocusStatus {
  const publisher = publisherFor(workspace, connections);
  const on: IntegrationId[] = [];
  const missing: FocusStatus["missing"] = [];
  for (const id of FOCUS_TOOLS) {
    if (!isEnabled(id)) continue;
    const allowed = toolAllowed(workspace, id);
    const state = toolReadiness(workspace, connections, id);
    if (allowed && (state === "connected" || state === "by_hand")) {
      on.push(id);
      continue;
    }
    if (state === "by_hand") continue;
    // One of Buffer and Postiz is enough, and either one covers every feed.
    if ((id === "buffer" || id === "postiz") && (publisher || missing.some((m) => m.id === "buffer" || m.id === "postiz"))) continue;
    if (!connectable(id)) continue;
    missing.push({ id, locked: !allowed });
  }
  // What this plan can connect today comes before what needs an upgrade. With no feed connected
  // yet, Buffer or Postiz comes first, because that one connection covers all of them.
  const hasFeed = FEEDS.some((id) => on.includes(id) && toolReadiness(workspace, connections, id) === "connected");
  const rank = (m: { id: IntegrationId; locked: boolean }) => (m.locked ? 2 : 0) + (!hasFeed && (m.id === "buffer" || m.id === "postiz") ? 0 : 1);
  missing.sort((a, b) => rank(a) - rank(b));
  return { on, missing };
}
