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

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(String(url));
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

  it("keeps the handoff for platforms that are not signed in", async () => {
    const r = await executeAction(db, ws, action("youtube", { kind: "clip", hook: "h", caption: "c", shots: [], lengthSeconds: 20 }));
    expect(r.handoffUrl).toBe("https://studio.youtube.com/");
  });
});
