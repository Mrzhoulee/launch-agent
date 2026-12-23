import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let later: (() => unknown)[] = [];
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => void later.push(fn),
}));

import { signUp } from "@/lib/accounts";
import { addDraft } from "@/lib/agent/draft-fixture";
import { encryptJson } from "@/lib/crypto";
import { getDb, type Db } from "@/lib/db";
import { connections, type Workspace } from "@/lib/db/schema";
import { newId } from "@/lib/ids";
import { draftVersion } from "@/lib/slack/message";
import { linkPerson } from "@/lib/slack/people";
import { POST } from "./route";

const SECRET = "slack_test_secret";
let db: Db;
let workspace: Workspace;
let answers: { url: string; body: Record<string, unknown> }[];

function tap(value: string, fields: Record<string, unknown> = {}, secret = SECRET): Request {
  const raw = new URLSearchParams({
    payload: JSON.stringify({
      type: "block_actions",
      team: { id: "T1", domain: "trailnotes" },
      user: { id: "U1", username: "maya", team_id: "T1" },
      response_url: "https://hooks.slack.com/actions/T1/1/abc",
      actions: [{ type: "button", action_id: "deny", value }],
      ...fields,
    }),
  }).toString();
  const t = String(Math.floor(Date.now() / 1000));
  const signature = `v0=${createHmac("sha256", secret).update(`v0:${t}:${raw}`).digest("hex")}`;
  return new Request("http://localhost/api/slack/interactions", { method: "POST", body: raw, headers: { "x-slack-request-timestamp": t, "x-slack-signature": signature } });
}

const runLater = async () => {
  for (const fn of later.splice(0)) await fn();
};

beforeAll(async () => {
  vi.stubEnv("SLACK_SIGNING_SECRET", SECRET);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    answers.push({ url, body: JSON.parse(String(init.body)) });
    return new Response("ok");
  });
  db = await getDb();
  const made = await signUp(db, { name: "Maya Chen", email: "maya@route.example", company: "Trail Notes", password: "a long enough password", timezone: "UTC" });
  workspace = made.workspace;
  await db
    .insert(connections)
    .values({ id: newId("con"), workspaceId: workspace.id, integrationId: "slack", secrets: encryptJson({ url: "https://hooks.slack.com/services/T1/B1/x", teamId: "T1" }), connectedAt: new Date() });
  await linkPerson(db, { workspaceId: workspace.id, slackId: "T1:U1", userId: made.user.id });
});

beforeEach(() => {
  answers = [];
  later = [];
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the address Slack calls", () => {
  it("answers at once, then updates the message for everyone", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hello" });
    const res = await POST(tap(`${draft.id}.${draftVersion(draft)}`));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(answers).toEqual([]);
    await runLater();
    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({ url: "https://hooks.slack.com/actions/T1/1/abc", body: { replace_original: true, text: "Denied by Maya Chen. It will not go out." } });
  });

  it("answers a stranger in private, without touching the message", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hello" });
    await POST(tap(`${draft.id}.${draftVersion(draft)}`, { user: { id: "U9", username: "zed", team_id: "T1" } }));
    await runLater();
    expect(answers[0]!.body).toMatchObject({ response_type: "ephemeral", replace_original: false });
  });

  it("refuses a tap that is not from Slack", async () => {
    const draft = await addDraft(db, workspace, { kind: "message", text: "Hello" });
    const res = await POST(tap(`${draft.id}.${draftVersion(draft)}`, {}, "guessed"));
    expect(res.status).toBe(401);
    expect(later).toEqual([]);
  });

  it("says yes to buttons that need nothing, like Open in Ignita", async () => {
    const res = await POST(tap("", { actions: [{ type: "button", action_id: "open" }] }));
    expect(res.status).toBe(200);
    expect(later).toEqual([]);
  });
});
