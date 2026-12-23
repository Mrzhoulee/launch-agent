import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createInvite, signInWithGoogle, signUp } from "./accounts";
import { getDb, type Db } from "./db";
import { launches, workspaces, type Launch, type Workspace } from "./db/schema";
import { newId } from "./ids";
import { alertFirstLaunch, alertPaid, alertSignup } from "./owner-alerts";
import { eq } from "drizzle-orm";

const HOOK = "https://hooks.slack.com/services/T0/B0/secret";
let db: Db;
let posts: { url: string; text: string }[];
let slack: () => Promise<Response>;

const person = (name: string, company: string) => ({
  name,
  company,
  email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@alerts.example`,
  password: "a long enough password",
  timezone: "UTC",
});

async function addLaunch(workspace: Workspace, fields: Partial<Launch> = {}): Promise<Launch> {
  const [row] = await db
    .insert(launches)
    .values({
      id: newId("lch"),
      workspaceId: workspace.id,
      name: "Trail Notes 2.0",
      type: "product",
      product: "Hiking notes",
      audience: "Hikers",
      goal: "100 signups",
      link: "https://trailnotes.example",
      launchDate: "2027-01-14",
      channels: ["x"],
      contacts: [],
      createdAt: new Date(),
      ...fields,
    })
    .returning();
  return row!;
}

const sub = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  status: "active",
  customer: "cus_1",
  items: { data: [{ id: "si_1", price: { id: "price_1", recurring: { interval: "month" } } }] },
  metadata: {},
  ...fields,
});

beforeAll(async () => {
  db = await getDb();
});

beforeEach(() => {
  posts = [];
  slack = async () => new Response("ok");
  vi.stubEnv("SIGNUPS_SLACK_WEBHOOK_URL", HOOK);
  vi.stubEnv("APP_URL", "https://www.ignita.dev");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    posts.push({ url: String(url), text: JSON.parse(String(init.body)).text });
    return slack();
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a signup", () => {
  it("says who joined, their company and their email", async () => {
    const { user, workspace } = await signUp(db, person("Maya Chen", "Trail Notes"));
    await alertSignup(db, { user, workspace });
    expect(posts).toEqual([
      {
        url: HOOK,
        text: [
          "*Maya Chen* signed up",
          "Company: Trail Notes",
          "Email: maya.chen@alerts.example",
          "<https://www.ignita.dev/app/online|See who is online>",
        ].join("\n"),
      },
    ]);
  });

  it("leaves out the company when Google signup made it up from the email", async () => {
    const { user, workspace } = await signInWithGoogle(db, { email: "sam.lee@alerts.example", timezone: "UTC" });
    await alertSignup(db, { user, workspace, google: true });
    expect(posts[0]!.text.split("\n").slice(0, 2)).toEqual(["*Sam Lee* signed up with Google", "Email: sam.lee@alerts.example"]);
  });

  it("says whose team someone joined", async () => {
    const owner = await signUp(db, person("Olive Owner", "Olive Co"));
    await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, owner.workspace.id));
    const inviteToken = await createInvite(db, owner.workspace.id, owner.user);
    const { user, workspace } = await signUp(db, { ...person("Tim Mate", "ignored"), inviteToken });
    await alertSignup(db, { user, workspace, team: true });
    expect(posts[0]!.text.split("\n").slice(0, 2)).toEqual(["*Tim Mate* joined the Olive Co team", "Email: tim.mate@alerts.example"]);
  });

  it("shows typed text as plain text on one line, so nobody can mention everyone or fake a line", async () => {
    const { user, workspace } = await signUp(db, { ...person("Eve", "Evil & Co"), name: "<!channel> Eve\n*Maya* started the Team plan" });
    await alertSignup(db, { user, workspace });
    const lines = posts[0]!.text.split("\n");
    expect(lines[0]).toBe("*&lt;!channel&gt; Eve *Maya* started the Team plan* signed up");
    expect(lines[1]).toBe("Company: Evil &amp; Co");
    expect(lines).toHaveLength(4);
  });
});

describe("when Slack is not there", () => {
  it("sends nothing without a link", async () => {
    vi.stubEnv("SIGNUPS_SLACK_WEBHOOK_URL", "");
    const { user, workspace } = await signUp(db, person("Nora Nolink", "None"));
    await alertSignup(db, { user, workspace });
    expect(posts).toEqual([]);
  });

  it("sends nothing to a link that is not Slack's", async () => {
    vi.stubEnv("SIGNUPS_SLACK_WEBHOOK_URL", "https://hooks.slack.com.evil.example/services/T0/B0/secret");
    const { user, workspace } = await signUp(db, person("Nina Notslack", "None"));
    await alertSignup(db, { user, workspace });
    expect(posts).toEqual([]);
  });

  it("logs a Slack error without throwing, and lets a later event try again", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    slack = async () => new Response("no_service", { status: 404 });
    const { user, workspace } = await signUp(db, person("Rae Retry", "Retry"));
    await expect(alertSignup(db, { user, workspace })).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("secret");

    slack = async () => new Response("ok");
    await alertSignup(db, { user, workspace });
    expect(posts).toHaveLength(2);
  });

  it("gives up on a Slack that never answers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const signals: (AbortSignal | null | undefined)[] = [];
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(new Error("too slow")));
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      signals.push(init.signal);
      init.signal?.throwIfAborted();
      return new Response("ok");
    });
    const { user, workspace } = await signUp(db, person("Hal Hang", "Hang"));
    await expect(alertSignup(db, { user, workspace })).resolves.toBeUndefined();
    expect(timeout).toHaveBeenCalledWith(4000);
    expect(signals).toHaveLength(1);
  });
});

describe("a first launch", () => {
  it("says what they are launching, when, the link and who", async () => {
    const { user, workspace } = await signUp(db, person("Lia Launch", "Trail Notes"));
    const launch = await addLaunch(workspace);
    await alertFirstLaunch(db, workspace, launch, user.id);
    expect(posts.map((p) => p.text)).toEqual([
      [
        "*Trail Notes* started their first launch",
        "Product launch: Trail Notes 2.0, Thu, Jan 14",
        "Link: https://trailnotes.example",
        "By: Lia Launch, lia.launch@alerts.example",
      ].join("\n"),
    ]);
  });

  it("is sent once, and not for people who launched before", async () => {
    const { user, workspace } = await signUp(db, person("Ona Once", "Once"));
    const first = await addLaunch(workspace, { createdAt: new Date(Date.now() - 60_000) });
    const second = await addLaunch(workspace);
    await alertFirstLaunch(db, workspace, second, user.id);
    expect(posts).toHaveLength(0);
    await alertFirstLaunch(db, workspace, first, user.id);
    await alertFirstLaunch(db, workspace, first, user.id);
    expect(posts).toHaveLength(1);
  });
});

describe("a payment", () => {
  it("says the plan, how often they pay and who", async () => {
    const { workspace } = await signUp(db, person("Pia Pays", "Pays Co"));
    await alertPaid(db, workspace, sub("sub_pia"), "team");
    expect(posts.map((p) => p.text)).toEqual(["*Pays Co* started the Team plan, paid monthly\nBy: Pia Pays, pia.pays@alerts.example"]);
  });

  it("says yearly, and when free months come first", async () => {
    const { workspace } = await signUp(db, person("Yara Year", "Year Co"));
    const yearly = { data: [{ id: "si_1", price: { id: "price_2", recurring: { interval: "year" } } }] };
    await alertPaid(db, workspace, sub("sub_yara", { status: "trialing", items: yearly, metadata: { freeMonths: "2" } }), "pro");
    expect(posts[0]!.text.split("\n")[0]).toBe("*Year Co* started the Pro plan, paid yearly after 2 free months");
  });

  it("is sent once per purchase, even when Stripe's events arrive together", async () => {
    const { workspace } = await signUp(db, person("Tri Triple", "Triple"));
    await Promise.all([1, 2, 3].map(() => alertPaid(db, workspace, sub("sub_tri"), "starter")));
    expect(posts).toHaveLength(1);
  });

  it("waits until the payment went through", async () => {
    const { workspace } = await signUp(db, person("Ivy Incomplete", "Ivy"));
    await alertPaid(db, workspace, sub("sub_ivy", { status: "incomplete" }), "starter");
    expect(posts).toHaveLength(0);
    await alertPaid(db, workspace, sub("sub_ivy"), "starter");
    expect(posts).toHaveLength(1);
  });
});
