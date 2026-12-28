import type { Db } from "../db";
import { getConnection, readSecrets } from "../store";
import type { GoogleScope } from "./catalog";
import { GOOGLE_TOOL, type GoogleSecrets } from "./google";
import { ToolError } from "./http";
import { analyticsProperties } from "./metrics";
import { sheetsCreate, type SheetsSecrets } from "./people";

/** A Google tool that signed in but cannot be used yet. The code picks the message on the Tools page. */
export class GoogleSetupError extends Error {
  constructor(
    public code: "google_api_off" | "google_analytics_empty",
    message: string,
  ) {
    super(message);
  }
}

/** Gets a Google tool ready right after sign in: makes the sheet, or picks the Analytics property. */
export async function googleSetup(
  db: Db,
  workspaceId: string,
  scope: GoogleScope,
  secrets: GoogleSecrets,
  email: string | null,
): Promise<{ secrets: Record<string, unknown>; label: string | null }> {
  if (scope !== "sheets" && scope !== "analytics") return { secrets, label: email };
  try {
    if (scope === "sheets") {
      // Signing in again keeps writing to the same sheet.
      const before = readSecrets<SheetsSecrets>(await getConnection(db, workspaceId, GOOGLE_TOOL.sheets));
      const sheet = before?.spreadsheetId && before.email === email ? { spreadsheetId: before.spreadsheetId, url: before.url } : await sheetsCreate(secrets.accessToken);
      return { secrets: { ...secrets, ...sheet, email }, label: email };
    }
    const [first] = await analyticsProperties(secrets.accessToken);
    if (!first) throw new GoogleSetupError("google_analytics_empty", "That Google account has no Google Analytics property.");
    return { secrets: { ...secrets, property: first.id, propertyName: first.name }, label: first.name };
  } catch (err) {
    // Google answers 403 when the API is not switched on in Ignita's own Google project.
    if (err instanceof ToolError && err.status === 403) throw new GoogleSetupError("google_api_off", err.message);
    throw err;
  }
}
