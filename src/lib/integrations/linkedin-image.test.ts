import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createLaunch } from "../agent/launches";
import { getDb, type Db } from "../db";
import { media, workspaces, type Action, type Workspace } from "../db/schema";
import { createWorkspace, upsertConnection } from "../store";
import type { ActionAsset, ActionPayload } from "../types";
import { executeAction } from "./execute";

/** A LinkedIn post goes out together with its picture, and Reddit opens in the right community. */

let db: Db;
let ws: Workspace;
let calls: { method: string; url: string; body: unknown; headers: Record<string, string> }[] = [];
let uploadUrl = "https://www.linkedin.com/dms-uploads/abc/uploaded-image/0";

const image: ActionAsset = { type: "image", id: "med_li", url: "/api/media/med_li", label: "Canva design", from: "canva" };
const action = (integrationId: Action["integrationId"], payload: ActionPayload, assets: ActionAsset[] = []) =>
  ({ id: "acn_li", workspaceId: ws.id, launchId: "x", integrationId, kind: payload.kind, payload, assets, prospectId: null }) as unknown as Action;

beforeAll(async () => {
  db = await getDb();
  ws = await createWorkspace(db, { name: "LinkedIn", timezone: "Asia/Bangkok" });
  [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "linkedin", secrets: { accessToken: "lt", expiresAt: Date.now() + 86_400_000 * 30, personUrn: "urn:li:person:1" }, connected: true });
  const launch = await createLaunch(db, ws, {
    name: "Pics", type: "product", product: "p", audience: "a", goal: "10 users", goalTarget: 10, voice: "", link: "",
    launchDate: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10), channels: ["linkedin"], contacts: [],
  });
  await db.insert(media).values({ id: "med_li", workspaceId: ws.id, launchId: launch.id, groupId: "g", size: "design", width: 1200, height: 627, mime: "image/jpeg", data: Buffer.from("pic").toString("base64"), description: "Your notes, readable later", createdAt: new Date() });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? "GET", url: String(url), body: init.body, headers: init.headers as Record<string, string> });
      if (String(url).includes("/rest/images")) return new Response(JSON.stringify({ value: { uploadUrl, image: "urn:li:image:9" } }));
      if (String(url).includes("/rest/posts")) return new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:7" } });
      return new Response("", { status: 201 });
    }),
  );
});
beforeEach(() => {
  calls = [];
});
afterAll(() => vi.unstubAllGlobals());

describe("LinkedIn posts with a picture", () => {
  it("uploads the picture first and posts it with its description", async () => {
    const r = await executeAction(db, ws, action("linkedin", { kind: "post", text: "Hello" }, [image]));
    expect(r).toMatchObject({ externalId: "urn:li:share:7", note: "Posted to LinkedIn with your image." });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST https://api.linkedin.com/rest/images?action=initializeUpload",
      `PUT ${uploadUrl}`,
      "POST https://api.linkedin.com/rest/posts",
    ]);
    expect(JSON.parse(calls[0]!.body as string)).toEqual({ initializeUploadRequest: { owner: "urn:li:person:1" } });
    expect(Buffer.from(calls[1]!.body as Uint8Array).toString()).toBe("pic");
    expect(JSON.parse(calls[2]!.body as string).content).toEqual({ media: { id: "urn:li:image:9", altText: "Your notes, readable later" } });
  });

  it("posts plain text as before", async () => {
    const r = await executeAction(db, ws, action("linkedin", { kind: "post", text: "Hello" }));
    expect(r.note).toBe("Posted to LinkedIn.");
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body as string)).not.toHaveProperty("content");
  });

  it("sends the picture and the token only to LinkedIn, and posts nothing when the upload goes wrong", async () => {
    uploadUrl = "https://evil.example/upload";
    await expect(executeAction(db, ws, action("linkedin", { kind: "post", text: "Hello" }, [image]))).rejects.toThrow(/did not take the image/);
    expect(calls).toHaveLength(1);
  });
});

describe("a Reddit post", () => {
  const post = (subreddit?: string): ActionPayload => ({ kind: "listing", title: "How I plan hikes", tagline: "", body: "Notes", firstComment: "", ...(subreddit ? { subreddit } : {}) });

  it("opens in the community it was written for", async () => {
    const r = await executeAction(db, ws, action("reddit", post("hiking")));
    expect(r.handoffUrl).toMatch(/^https:\/\/www\.reddit\.com\/r\/hiking\/submit\?/);
    expect(r.note).toContain("r/hiking");
  });

  it("lets the person pick when Claude was not sure", async () => {
    expect((await executeAction(db, ws, action("reddit", post()))).handoffUrl).toMatch(/^https:\/\/www\.reddit\.com\/submit\?/);
  });
});
