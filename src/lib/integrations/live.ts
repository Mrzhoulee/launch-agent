import { INTEGRATION_IDS, type IntegrationId } from "../types";
import { CATALOG, isEnabled } from "./catalog";
import { isSignInTool, signInOpen } from "./oauth";

/** Google tools that need an API switched on in the Google project first. Set these to true once it is. */
export const GOOGLE_READY_ENV: Partial<Record<IntegrationId, string>> = {
  google_sheets: "GOOGLE_SHEETS_READY",
  google_analytics: "GOOGLE_ANALYTICS_READY",
};

/**
 * True when people can use this tool on this server. A tool stays hidden until
 * the server has what it needs: its app keys and approval, or its API switched on at Google.
 */
export function toolLive(id: IntegrationId): boolean {
  if (!isEnabled(id)) return false;
  const flag = GOOGLE_READY_ENV[id];
  if (flag && process.env[flag] !== "true") return false;
  return CATALOG[id].connect.type !== "signin" || (isSignInTool(id) && signInOpen(id));
}

/** Every tool people can use right now, for lists and counts. */
export function liveTools(): IntegrationId[] {
  return INTEGRATION_IDS.filter(toolLive);
}
