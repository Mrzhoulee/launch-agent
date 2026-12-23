import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

let session: unknown = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));

import { createInvite, signUp } from "@/lib/accounts";
import { getDb, type Db } from "@/lib/db";
import { workspaces, type User, type Workspace } from "@/lib/db/schema";
import { linkToken, personFor } from "@/lib/slack/people";
import { linkSlackAction } from "./slack";

let db: Db;
let workspace: Workspace;
let tim: User;
let stranger: { user: User; workspace: Workspace };
const person = (name: string) => ({ name, email: `${name.toLowerCase()}@link.example`, company: `${name} Co`, password: "a long enough password", timezone: "UTC" });
const token = (now?: Date) => linkToken({ workspaceId: workspace.id, slackId: "T1:U2", slackName: "tim" }, now);

beforeAll(async () => {
  db = await getDb();
  const owner = await signUp(db, person("Maya"));
  workspace = owner.workspace;
  await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, workspace.id));
  ({ user: tim } = await signUp(db, { ...person("Tim"), inviteToken: await createInvite(db, workspace.id, owner.user) }));
  stranger = await signUp(db, person("Sid"));
});

describe("linking a teammate's Slack", () => {
  it("asks them to sign in first", async () => {
    session = null;
    expect((await linkSlackAction(token())).error).toBe("Sign in to Ignita first, then press the button in Slack again.");
  });

  it("refuses an old link", async () => {
    session = { db, user: tim, workspace };
    expect((await linkSlackAction(token(new Date(Date.now() - 2 * 3_600_000)))).error).toBe("This link has expired. Press the button in Slack again for a new one.");
  });

  it("refuses someone who is not on the team", async () => {
    session = { db, user: stranger.user, workspace: stranger.workspace };
    expect((await linkSlackAction(token())).error).toBe("You are not on the Maya Co team in Ignita yet. Ask Maya for an invite, then press the button in Slack again.");
    expect(await personFor(db, workspace.id, "T1:U2")).toBeNull();
  });

  it("links a teammate, whichever workspace they have open", async () => {
    session = { db, user: tim, workspace: stranger.workspace };
    expect(await linkSlackAction(token())).toEqual({});
    expect((await personFor(db, workspace.id, "T1:U2"))?.name).toBe("Tim");
  });
});
