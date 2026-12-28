import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { workspaces, type Action, type Workspace } from "../db/schema";
import { createWorkspace, upsertConnection } from "../store";
import type { ActionPayload, IntegrationId } from "../types";
import { executeAction } from "./execute";

/** Buffer posts for channels without their own sign in, and never twice. WordPress and Outlook run from the queue. */

let db: Db;
let ws: Workspace;
let urls: string[] = [];

const action = (integrationId: IntegrationId, payload: ActionPayload) =>
  ({ id: "act_1", workspaceId: ws.id, launchId: "lch_1", integrationId, kind: payload.kind, payload, assets: [], prospectId: null }) as unknown as Action;

const connect = (integrationId: IntegrationId, secrets: object) => upsertConnection(db, { workspaceId: ws.id, integrationId, secrets, connected: true });

beforeAll(async () => {
  db = await getDb();
  ws = await createWorkspace(db, { name: "Buffer", timezone: "Asia/Bangkok" });
  [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
  await connect("buffer", { apiKey: "bk" });
  await connect("mastodon", { server: "mastodon.social", accessToken: "mt" });
  await connect("wordpress", { site: "https://b.com", username: "otto", appPassword: "p" });
  await connect("outlook", { accessToken: "ot", refreshToken: "r", expiresAt: Date.now() + 9e7 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      urls.push(String(url));
      const body = String(init.body ?? "");
      if (body.includes("createPost")) return new Response(JSON.stringify({ data: { createPost: { post: { id: "p1" } } } }));
      if (body.includes("organizations")) return new Response(JSON.stringify({ data: { account: { organizations: [{ id: "org" }] } } }));
      if (body.includes("channels")) return new Response(JSON.stringify({ data: { channels: ["threads", "mastodon"].map((service) => ({ id: service, name: "ignita", service })) } }));
      if (String(url).endsWith("/api/v1/statuses")) return new Response(JSON.stringify({ id: "9", url: "https://mastodon.social/@ignita/9" }));
      if (String(url).endsWith("/wp/v2/posts")) return new Response(JSON.stringify({ id: 7 }));
      if (String(url).endsWith("/sendMail")) return new Response(null, { status: 202 });
      return new Response("{}");
    }),
  );
});

beforeEach(() => void (urls = []));

describe("Buffer in the queue", () => {
  it("posts for a channel that has no sign in of its own", async () => {
    expect((await executeAction(db, ws, action("threads", { kind: "post", text: "Hi" }))).note).toBe("Sent to ignita through Buffer.");
  });

  it("leaves a channel with its own sign in alone, so nothing goes out twice", async () => {
    expect((await executeAction(db, ws, action("mastodon", { kind: "post", text: "Hi" }))).note).toBe("Posted to Mastodon.");
    expect(urls.some((u) => u.includes("buffer"))).toBe(false);
  });

  it("opens the post by hand when Buffer has no account for it", async () => {
    expect((await executeAction(db, ws, action("x", { kind: "post", text: "Hi" }))).handoffUrl).toMatch(/^https:\/\/x\.com\/intent/);
  });
});

describe("WordPress and Outlook in the queue", () => {
  it("saves an article as a draft", async () => {
    expect(await executeAction(db, ws, action("wordpress", { kind: "article", title: "T", body: "Hi", tags: [] }))).toMatchObject({ externalId: "7", note: expect.stringContaining("draft on your WordPress site") });
  });

  it("sends an email, and asks who it is for when nobody is set", async () => {
    const mail = { kind: "email" as const, to: "dana@acme.com", toName: "Dana", subject: "Hi", body: "Hello" };
    expect((await executeAction(db, ws, action("outlook", mail))).note).toBe("Sent to dana@acme.com.");
    await expect(executeAction(db, ws, action("outlook", { ...mail, to: "" }))).rejects.toThrow(/Add who this email goes to/);
  });
});
