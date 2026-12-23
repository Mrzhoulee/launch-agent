import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signUp } from "../accounts";
import { encryptJson } from "../crypto";
import { getDb, type Db } from "../db";
import { activity, connections, workspaces, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { getWorkspaceById } from "../store";
import { sendApprovalAlert } from "./alerts";
import { addDraft } from "./draft-fixture";

let db: Db;
let n = 0;
let posts: { text: string; blocks?: { type: string; elements?: { action_id?: string }[] }[] }[];
/** Which posts to Slack fail, counting from 1. */
let failing: (post: number) => boolean;
let tries = 0;

/** A workspace with Slack connected and picked for alerts. */
async function team(secrets: Record<string, string> = { teamId: "T1" }, fields: Partial<Workspace> = {}): Promise<string> {
  const { workspace } = await signUp(db, { name: "Maya", email: `maya${++n}@alerts2.example`, company: "Trail Notes", password: "a long enough password", timezone: "UTC" });
  await db
    .update(workspaces)
    .set({ plan: "starter", planStatus: "active", quietStart: null, quietEnd: null, alertChannel: "slack", ...fields })
    .where(eq(workspaces.id, workspace.id));
  await db
    .insert(connections)
    .values({ id: newId("con"), workspaceId: workspace.id, integrationId: "slack", secrets: encryptJson({ url: "https://hooks.slack.com/services/T1/B1/x", ...secrets }), connectedAt: new Date() });
  return workspace.id;
}
const load = async (id: string) => (await getWorkspaceById(db, id))!;
const alert = async (id: string) => sendApprovalAlert(db, await load(id));
const addTo = async (id: string, text: string, scheduledFor?: Date) => addDraft(db, await load(id), { kind: "message", text }, scheduledFor ? { scheduledFor } : {});
const cards = () => posts.filter((p) => p.blocks?.some((b) => b.type === "actions"));
const day = (d: number) => new Date(Date.UTC(2027, 0, d, 18));

beforeAll(async () => {
  db = await getDb();
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (failing(++tries)) return new Response("no_service", { status: 500 });
    posts.push(JSON.parse(String(init.body)));
    return new Response("ok");
  });
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  posts = [];
  tries = 0;
  failing = () => false;
  vi.stubEnv("SLACK_SIGNING_SECRET", "slack_test_secret");
  vi.stubEnv("APP_URL", "https://www.ignita.dev");
});

describe("new drafts in Slack", () => {
  it("sends each one once with its buttons, the soonest first", async () => {
    const id = await team();
    await addTo(id, "Second", day(15));
    await addTo(id, "First", day(14));
    expect(await alert(id)).toBe(true);
    expect(cards()).toHaveLength(2);
    expect(JSON.stringify(posts[0])).toContain("First");
    expect(JSON.stringify(posts[1])).toContain("Second");
    expect(posts[0]!.blocks!.at(-1)!.elements!.map((e) => e.action_id)).toEqual(["approve", "deny", "open"]);

    expect(await alert(id)).toBe(false);
    expect(posts).toHaveLength(2);
    await new Promise((r) => setTimeout(r, 5));
    await addTo(id, "Third", day(16));
    await alert(id);
    expect(posts).toHaveLength(3);
  });

  it("sends 10 at most, then says how many more wait", async () => {
    const id = await team();
    for (let i = 1; i <= 13; i++) await addTo(id, `Draft ${i}`, day(i));
    await alert(id);
    expect(cards()).toHaveLength(10);
    expect(posts).toHaveLength(11);
    expect(posts[10]!.text).toBe("3 more drafts are waiting for you in Ignita: https://www.ignita.dev/app");
  });

  it("keeps the one line alert for a pasted link, since its buttons would not reach Ignita", async () => {
    const id = await team({});
    await addTo(id, "Hello");
    await alert(id);
    expect(posts).toEqual([{ text: "Ignita: 1 new draft needs your OK. Review them here: https://www.ignita.dev/app" }]);
  });

  it("keeps the one line alert until the server can check taps", async () => {
    vi.stubEnv("SLACK_SIGNING_SECRET", "");
    const id = await team();
    await addTo(id, "Hello");
    await alert(id);
    expect(posts).toEqual([{ text: "Ignita: 1 new draft needs your OK. Review them here: https://www.ignita.dev/app" }]);
  });

  it("stays quiet in quiet hours and tells you after", async () => {
    const hour = new Date().getUTCHours();
    const id = await team(undefined, { quietStart: hour, quietEnd: (hour + 1) % 24 });
    await addTo(id, "Night");
    expect(await alert(id)).toBe(false);
    expect(posts).toEqual([]);
    await db.update(workspaces).set({ quietStart: null, quietEnd: null }).where(eq(workspaces.id, id));
    await alert(id);
    expect(cards()).toHaveLength(1);
  });
});

describe("when Slack has trouble", () => {
  it("skips one it refuses, counts it in the last line, and repeats nothing", async () => {
    const id = await team();
    for (const [i, text] of ["One", "Two", "Three"].entries()) await addTo(id, text, day(i + 1));
    failing = (post) => post === 2;
    await alert(id);
    expect(cards().map((c) => /One|Two|Three/.exec(JSON.stringify(c))![0])).toEqual(["One", "Three"]);
    expect(posts.at(-1)!.text).toBe("1 more draft is waiting for you in Ignita: https://www.ignita.dev/app");
    failing = () => false;
    await alert(id);
    expect(posts).toHaveLength(3);
  });

  it("gives up early when it is down, and tries again on the next run", async () => {
    const id = await team();
    for (let i = 1; i <= 6; i++) await addTo(id, `Draft ${i}`, day(i));
    failing = () => true;
    expect(await alert(id)).toBe(false);
    expect(tries).toBe(2);
    expect((await load(id)).lastAlertAt).toBeNull();
    const logged = await db.select().from(activity).where(eq(activity.workspaceId, id));
    expect(logged.filter((l) => l.message.startsWith("Could not send the approval alert"))).toHaveLength(1);
    failing = () => false;
    await alert(id);
    expect(cards()).toHaveLength(6);
  });

  it("never sends a draft twice when two runs overlap", async () => {
    const id = await team();
    await addTo(id, "Only once");
    const ws = await load(id);
    await Promise.all([sendApprovalAlert(db, ws), sendApprovalAlert(db, ws)]);
    expect(cards()).toHaveLength(1);
  });
});
