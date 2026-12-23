import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let session: unknown;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));

import { NextRequest } from "next/server";
import { signUp } from "@/lib/accounts";
import { getDb, type Db } from "@/lib/db";
import { workspaces, type User, type Workspace } from "@/lib/db/schema";
import type { SlackSecrets } from "@/lib/integrations/chat";
import { personFor } from "@/lib/slack/people";
import { getConnection, getWorkspaceById, readSecrets } from "@/lib/store";
import { GET } from "./route";

let db: Db;
let user: User;
let workspace: Workspace;

const slackSays = {
  ok: true,
  app_id: "A1",
  authed_user: { id: "U1" },
  team: { id: "T1", name: "Trail Notes HQ" },
  incoming_webhook: { channel: "#approvals", channel_id: "C1", configuration_url: "https://trail.slack.com/services/B1", url: "https://hooks.slack.com/services/T1/B1/x" },
};

async function comeBack(says: unknown = slackSays) {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(says)));
  session = { db, user, workspace: await getWorkspaceById(db, workspace.id), role: "owner" };
  const req = new NextRequest("http://localhost:3000/api/connect/oauth/slack/callback?state=abc&code=xyz", { headers: { cookie: `oauth_slack=abc.verifier.${workspace.id}` } });
  return GET(req, { params: Promise.resolve({ tool: "slack" }) });
}

beforeAll(async () => {
  vi.stubEnv("SLACK_CLIENT_ID", "id");
  vi.stubEnv("SLACK_CLIENT_SECRET", "secret");
  db = await getDb();
  ({ user, workspace } = await signUp(db, { name: "Maya Chen", email: "maya@connect.example", company: "Trail Notes", password: "a long enough password", timezone: "UTC" }));
});

beforeEach(() => db.update(workspaces).set({ plan: "starter", planStatus: "active", alertChannel: null }).where(eq(workspaces.id, workspace.id)));

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("signing in with Slack", () => {
  it("is all it takes: drafts go to that channel, and the person who connected it can approve", async () => {
    const res = await comeBack();
    expect(res.headers.get("location")).toBe("http://localhost:3000/app/tools?connected=slack");
    const connection = await getConnection(db, workspace.id, "slack");
    expect(connection?.label).toBe("#approvals in Trail Notes HQ");
    expect(readSecrets<SlackSecrets>(connection)).toEqual({ url: "https://hooks.slack.com/services/T1/B1/x", teamId: "T1" });
    expect((await getWorkspaceById(db, workspace.id))!.alertChannel).toBe("slack");
    expect((await personFor(db, workspace.id, "T1:U1"))?.id).toBe(user.id);
  });

  it("leaves alerts where they are when another chat tool was picked", async () => {
    await db.update(workspaces).set({ alertChannel: "telegram" }).where(eq(workspaces.id, workspace.id));
    await comeBack();
    expect((await getWorkspaceById(db, workspace.id))!.alertChannel).toBe("telegram");
  });

  it("changes nothing when Slack says no", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await comeBack({ ok: false, error: "invalid_code" });
    expect(res.headers.get("location")).toContain("error=signin_failed");
    expect((await getWorkspaceById(db, workspace.id))!.alertChannel).toBeNull();
    vi.restoreAllMocks();
  });
});
