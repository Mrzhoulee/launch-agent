import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { workspaces, type Action, type Workspace } from "../db/schema";
import { createWorkspace, upsertConnection } from "../store";
import type { ActionAsset, ActionPayload, IntegrationId } from "../types";
import { executeAction } from "./execute";

/** Approved items go out through the customer's own signed in accounts, and fall back to the one tap handoff when media is missing. */

let db: Db;
let ws: Workspace;
const urls: string[] = [];
let xStatus = 402;

const action = (integrationId: IntegrationId, payload: ActionPayload, assets: ActionAsset[] = []) =>
  ({ id: "act_1", workspaceId: ws.id, launchId: "lch_1", integrationId, kind: payload.kind, payload, assets, prospectId: null }) as unknown as Action;

beforeAll(async () => {
  db = await getDb();
  ws = await createWorkspace(db, { name: "Social", timezone: "Asia/Bangkok" });
  [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
  const far = Date.now() + 30 * 86_400_000;
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "facebook", secrets: { pageId: "111", pageToken: "pt", pageName: "Ignita" }, label: "Ignita", connected: true });
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "instagram", secrets: { accessToken: "it", expiresAt: far, userId: "178", username: "ignita" }, connected: true });
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "tiktok", secrets: { accessToken: "tt", expiresAt: far, openId: "o", name: "Ignita" }, connected: true });

  await upsertConnection(db, { workspaceId: ws.id, integrationId: "x", secrets: { accessToken: "xt", expiresAt: far, userId: "1", username: "ignita" }, connected: true });
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "mastodon", secrets: { server: "mastodon.social", accessToken: "mt" }, connected: true });
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "pinterest", secrets: { accessToken: "pt", expiresAt: far, boardId: "77", boardName: "Launches", sandbox: true }, connected: true });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(String(url));
      if (String(url).endsWith("/2/tweets")) return new Response(JSON.stringify({ title: "CreditsDepleted" }), { status: xStatus });
      if (String(url).endsWith("/api/v1/statuses")) return new Response(JSON.stringify({ id: "9", url: "https://mastodon.social/@ignita/9" }));
      if (String(url).endsWith("/v5/pins")) return new Response(JSON.stringify({ id: "555" }));
      if (String(url).endsWith("/111/feed")) return new Response(JSON.stringify({ id: "111_9" }));
      if (String(url).endsWith("/111/photos")) return new Response(JSON.stringify({ id: "5", post_id: "111_5" }));
      return new Response("{}");
    }),
  );
});

describe("posting with signed in accounts", () => {
  it("posts to the Facebook Page", async () => {
    const r = await executeAction(db, ws, action("facebook", { kind: "post", text: "Launch day" }));
    expect(r.note).toBe("Posted to Ignita on Facebook.");
    expect(r.url).toBe("https://www.facebook.com/111_9");
  });

  it("gives Facebook a signed public link to the post's image", async () => {
    urls.length = 0;
    const r = await executeAction(db, ws, action("facebook", { kind: "post", text: "Look" }, [{ type: "image", id: "med_1", url: "/api/media/med_1", label: "Wide image" }]));
    expect(r.note).toBe("Posted to Ignita on Facebook with your image.");
    expect(urls[0]).toMatch(/\/111\/photos$/);
  });

  it("hands an Instagram post back when it has no image, without calling Instagram", async () => {
    urls.length = 0;
    const r = await executeAction(db, ws, action("instagram", { kind: "post", text: "No picture" }));
    expect(r.handoffUrl).toBe("https://www.instagram.com/");
    expect(r.note).toMatch(/need an image/);
    expect(urls).toEqual([]);
  });

  it("hands a TikTok clip back when it has no video link", async () => {
    const r = await executeAction(db, ws, action("tiktok", { kind: "clip", hook: "h", caption: "c", shots: [], lengthSeconds: 20 }));
    expect(r.handoffUrl).toBe("https://www.tiktok.com/upload");
    expect(r.note).toMatch(/Add a video link/);
  });

  it("lets the person publish on X for free when Ignita's posting credits run out", async () => {
    const r = await executeAction(db, ws, action("x", { kind: "post", text: "We are live" }));
    expect(r.handoffUrl).toBe("https://x.com/intent/post?text=We%20are%20live");
    expect(r.note).toMatch(/one tap/);
  });

  it("still reports other X problems", async () => {
    xStatus = 403;
    await expect(executeAction(db, ws, action("x", { kind: "post", text: "We are live" }))).rejects.toThrow(/403/);
  });

  it("posts to Mastodon", async () => {
    const r = await executeAction(db, ws, action("mastodon", { kind: "post", text: "Hello" }));
    expect(r).toMatchObject({ url: "https://mastodon.social/@ignita/9", note: "Posted to Mastodon." });
  });

  it("pins an image to the picked board, and hands a post without one back", async () => {
    const image: ActionAsset = { type: "image", id: "med_1", url: "/api/media/med_1", label: "Instagram image" };
    const r = await executeAction(db, ws, action("pinterest", { kind: "post", text: "Launch tips\nRead them at https://ignita.dev." }, [image]));
    expect(r).toMatchObject({ url: "https://www.pinterest.com/pin/555/", note: "Pinned to Launches. Only you can see it until Pinterest approves Ignita." });
    const bare = await executeAction(db, ws, action("pinterest", { kind: "post", text: "No picture" }));
    expect(bare.note).toMatch(/need an image/);
  });

  it("keeps the handoff for platforms that are not signed in", async () => {
    const r = await executeAction(db, ws, action("youtube", { kind: "clip", hook: "h", caption: "c", shots: [], lengthSeconds: 20 }));
    expect(r.handoffUrl).toBe("https://studio.youtube.com/");
  });
});
