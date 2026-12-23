import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Work Next.js runs once the response is on its way. */
let later: (() => unknown)[] = [];
const jar = new Map<string, string>();
let google = { email: "", verified: true };

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => void later.push(fn),
}));
vi.mock("@/lib/integrations/google", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/integrations/google")>()),
  exchangeGoogleSignIn: async () => google,
}));

import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { GET as googleCallback } from "@/app/api/connect/google/callback/route";
import { createInvite, signUp } from "@/lib/accounts";
import { createLaunch, planLaunch } from "@/lib/agent/launches";
import { getDb, type Db } from "@/lib/db";
import { launches, users, workspaces } from "@/lib/db/schema";
import { signUpAction } from "./accounts";

let db: Db;
let posts: string[];
let slackWorks = true;

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ password: "a long enough password", timezone: "UTC", ...fields })) f.set(k, v);
  return f;
};
const runLater = async () => {
  for (const fn of later.splice(0)) await fn();
};
const firstLines = () => posts.map((p) => p.split("\n")[0]);
const launch = (name: string) => ({
  name,
  type: "product" as const,
  product: "Hiking notes",
  audience: "Hikers",
  goal: "100 signups",
  goalTarget: 100,
  voice: "",
  link: "",
  launchDate: "2027-01-14",
  channels: ["x" as const],
  contacts: [],
});

beforeAll(async () => {
  vi.stubEnv("SIGNUPS_SLACK_WEBHOOK_URL", "https://hooks.slack.com/services/T0/B0/secret");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (!String(url).startsWith("https://hooks.slack.com/")) throw new Error(`Unexpected request to ${url}`);
    if (!slackWorks) throw new Error("Slack is down");
    posts.push(JSON.parse(String(init.body)).text);
    return new Response("ok");
  });
  db = await getDb();
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  posts = [];
  later = [];
  slackWorks = true;
  jar.clear();
});

describe("signing up with a password", () => {
  it("tells Slack once the person is on their way in", async () => {
    await expect(signUpAction({}, form({ name: "Maya Chen", email: "maya@wired.example", company: "Trail Notes" }))).rejects.toThrow("redirect /app/launches/new");
    expect(posts).toEqual([]);
    await runLater();
    expect(firstLines()).toEqual(["*Maya Chen* signed up"]);
  });

  it("says when someone joined a team from an invite", async () => {
    const owner = await signUp(db, { name: "Olive", email: "olive@wired.example", company: "Olive Co", password: "a long enough password", timezone: "UTC" });
    await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, owner.workspace.id));
    const invite = await createInvite(db, owner.workspace.id, owner.user);
    await expect(signUpAction({}, form({ name: "Tim", email: "tim@wired.example", company: "", invite }))).rejects.toThrow("redirect /app");
    await runLater();
    expect(firstLines()).toEqual(["*Tim* joined the Olive Co team"]);
  });

  it("stays quiet when the signup is refused", async () => {
    const state = await signUpAction({}, form({ name: "Maya Again", email: "maya@wired.example", company: "Copy" }));
    expect(state.error).toMatch(/already exists/);
    await runLater();
    expect(posts).toEqual([]);
  });

  it("still signs people up when Slack is down", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    slackWorks = false;
    await expect(signUpAction({}, form({ name: "Dee", email: "dee@wired.example", company: "Down" }))).rejects.toThrow("redirect /app/launches/new");
    await expect(runLater()).resolves.toBeUndefined();
    expect(await db.select().from(users).where(eq(users.email, "dee@wired.example"))).toHaveLength(1);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});

describe("signing in with Google", () => {
  const comeBack = async (email: string) => {
    google = { email, verified: true };
    const req = new NextRequest("http://localhost:3000/api/connect/google/callback?state=abc&code=xyz", { headers: { cookie: "google_signin=abc.UTC." } });
    return googleCallback(req);
  };

  it("tells Slack about a new account, and not when they come back", async () => {
    const res = await comeBack("sam.lee@wired.example");
    expect(res.headers.get("location")).toBe("http://localhost:3000/app/launches/new");
    await runLater();
    expect(firstLines()).toEqual(["*Sam Lee* signed up with Google"]);

    await comeBack("sam.lee@wired.example");
    await runLater();
    expect(posts).toHaveLength(1);
  });

  it("stays quiet when someone who joined before the alerts comes back", async () => {
    await signUp(db, { name: "Early", email: "early@wired.example", company: "Early Co", password: "a long enough password", timezone: "UTC" });
    const res = await comeBack("early@wired.example");
    expect(res.headers.get("location")).toBe("http://localhost:3000/app");
    await runLater();
    expect(posts).toEqual([]);
  });
});

describe("launches", () => {
  it("tells Slack about the first launch only", async () => {
    const { user, workspace } = await signUp(db, { name: "Lia", email: "lia@wired.example", company: "Lia Co", password: "a long enough password", timezone: "UTC" });
    const first = await createLaunch(db, workspace, launch("One"), { userId: user.id });
    expect(firstLines()).toEqual(["*Lia Co* started their first launch"]);
    await createLaunch(db, workspace, launch("Two"), { userId: user.id });
    await planLaunch(db, workspace, first);
    expect(posts).toHaveLength(1);
  });

  it("stays quiet when someone from before the alerts rebuilds their plan", async () => {
    const { workspace } = await signUp(db, { name: "Old", email: "old@wired.example", company: "Old Co", password: "a long enough password", timezone: "UTC" });
    vi.stubEnv("SIGNUPS_SLACK_WEBHOOK_URL", "");
    const old = await createLaunch(db, workspace, launch("Before"));
    vi.stubEnv("SIGNUPS_SLACK_WEBHOOK_URL", "https://hooks.slack.com/services/T0/B0/secret");
    await planLaunch(db, workspace, old);
    expect(await db.select().from(launches).where(eq(launches.workspaceId, workspace.id))).toHaveLength(1);
    expect(posts).toEqual([]);
  });
});
