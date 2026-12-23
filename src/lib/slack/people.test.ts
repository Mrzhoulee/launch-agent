import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createInvite, signUp } from "../accounts";
import { getDb, type Db } from "../db";
import { memberships, workspaces, type User, type Workspace } from "../db/schema";
import { encryptJson } from "../crypto";
import { linkPerson, linkToken, personFor, readLinkToken } from "./people";

let db: Db;
let maya: User;
let tim: User;
let workspace: Workspace;
const person = (name: string) => ({ name, email: `${name.toLowerCase()}@people.example`, company: `${name} Co`, password: "a long enough password", timezone: "UTC" });

beforeAll(async () => {
  db = await getDb();
  ({ user: maya, workspace } = await signUp(db, person("Maya")));
  await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, workspace.id));
  const inviteToken = await createInvite(db, workspace.id, maya);
  ({ user: tim } = await signUp(db, { ...person("Tim"), inviteToken }));
});

describe("who is who in Slack", () => {
  it("knows a teammate once they are linked, in that workspace only", async () => {
    expect(await personFor(db, workspace.id, "T1:U1")).toBeNull();
    await linkPerson(db, { workspaceId: workspace.id, slackId: "T1:U1", userId: maya.id });
    expect((await personFor(db, workspace.id, "T1:U1"))?.name).toBe("Maya");
    const other = await signUp(db, person("Olga"));
    expect(await personFor(db, other.workspace.id, "T1:U1")).toBeNull();
  });

  it("follows the newest link when someone links again", async () => {
    await linkPerson(db, { workspaceId: workspace.id, slackId: "T1:U2", userId: maya.id });
    await linkPerson(db, { workspaceId: workspace.id, slackId: "T1:U2", userId: tim.id });
    expect((await personFor(db, workspace.id, "T1:U2"))?.name).toBe("Tim");
  });

  it("forgets someone the moment they leave the team", async () => {
    await linkPerson(db, { workspaceId: workspace.id, slackId: "T1:U3", userId: tim.id });
    await db.delete(memberships).where(and(eq(memberships.workspaceId, workspace.id), eq(memberships.userId, tim.id)));
    expect(await personFor(db, workspace.id, "T1:U3")).toBeNull();
  });
});

describe("the private link a teammate gets", () => {
  const now = new Date("2027-01-10T09:00:00Z");
  const who = { workspaceId: "ws_1", slackId: "T1:U1", slackName: "maya" };

  it("carries who it is for, for one hour", () => {
    const token = linkToken(who, now);
    expect(readLinkToken(token, new Date(now.getTime() + 59 * 60_000))).toEqual(who);
    expect(readLinkToken(token, new Date(now.getTime() + 61 * 60_000))).toBeNull();
  });

  it("cannot be changed or made up", () => {
    const token = linkToken(who, now);
    expect(readLinkToken(`${token.slice(0, -4)}AAAA`, now)).toBeNull();
    expect(readLinkToken("", now)).toBeNull();
    expect(readLinkToken("v1.a.b.c", now)).toBeNull();
    // Sealed with the same key, but made for something else, like a stored tool key.
    expect(readLinkToken(encryptJson({ ...who, until: now.getTime() + 1000 }), now)).toBeNull();
  });
});
