import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { actions, activity, launches, media, tasks, workspaces, type Action, type Workspace } from "../db/schema";
import { createLaunch } from "../agent/launches";
import { newId } from "../ids";
import { createWorkspace, getConnection, readSecrets, upsertConnection } from "../store";
import type { CanvaSecrets } from "../integrations/canva";
import type { ActionAsset, ActionPayload, IntegrationId } from "../types";
import { makeDesignNow, makeDesigns } from "./make";

/** Claude's designs, made in the person's own Canva. Canva is played by the fetch below. */

let db: Db;
let ws: Workspace;
let launchId: string;
let taskId: string;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const NOW = new Date();

type Call = { method: string; path: string; headers: Record<string, string>; body: unknown };
let calls: Call[];
let answer: (call: Call) => Response | undefined | Promise<Response | undefined>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const words = { headline: "Your hiking notes, readable a year later", sub: "", points: [] };

async function draft(integrationId: IntegrationId, payload: ActionPayload, assets: ActionAsset[], more: Partial<Action> = {}): Promise<Action> {
  const [row] = await db
    .insert(actions)
    .values({ id: newId("acn"), workspaceId: ws.id, launchId, taskId, integrationId, kind: payload.kind, payload, assets, status: "pending", scheduledFor: new Date(NOW.getTime() + 3_600_000), createdAt: NOW, ...more })
    .returning();
  return row!;
}
const post = (integrationId: IntegrationId, more: Partial<Action> = {}) => draft(integrationId, { kind: "post", text: "Hello" }, [{ type: "design", copy: words }], more);
const load = async (id: string) => (await db.select().from(actions).where(eq(actions.id, id)))[0]!;
const asset = <T extends ActionAsset["type"]>(a: Action, type: T) => a.assets.find((x) => x.type === type) as Extract<ActionAsset, { type: T }> | undefined;

beforeAll(async () => {
  db = await getDb();
});

beforeEach(async () => {
  ws = await createWorkspace(db, { name: "Designs", timezone: "Asia/Bangkok" });
  [ws] = (await db.update(workspaces).set({ plan: "team", planStatus: "active" }).where(eq(workspaces.id, ws.id)).returning()) as [Workspace];
  const launch = await createLaunch(db, ws, {
    name: "Trail Notes",
    type: "product",
    product: "Hiking notes",
    audience: "Hikers",
    goal: "100 users",
    goalTarget: 100,
    voice: "",
    link: "https://www.trailnotes.app/start",
    launchDate: new Date(NOW.getTime() + 10 * 86_400_000).toISOString().slice(0, 10),
    channels: ["linkedin", "x", "tiktok"],
    contacts: [],
  });
  launchId = launch.id;
  taskId = (await db.select().from(tasks).where(eq(tasks.launchId, launchId)).limit(1))[0]!.id;
  await upsertConnection(db, { workspaceId: ws.id, integrationId: "canva", secrets: { accessToken: "at", refreshToken: "rt", expiresAt: Date.now() + 3_600_000 }, connected: true });

  calls = [];
  answer = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const { host, pathname } = new URL(url);
      const call: Call = { method: init.method ?? "GET", path: host === "api.canva.com" ? pathname.replace("/rest/v1", "") : url, headers: (init.headers ?? {}) as Record<string, string>, body: init.body };
      calls.push(call);
      const special = await answer(call);
      if (special) return special;
      if (call.path === "/imports") return json({ job: { id: "imp1", status: "success", result: { designs: [{ id: "DAF1", urls: { edit_url: "https://www.canva.com/api/design/x/edit" } }] } } });
      if (call.path === "/exports") return json({ job: { id: "exp1", status: "success", urls: ["https://export-download.canva.com/a.jpg"] } });
      if (url.startsWith("https://export-download.canva.com/")) return new Response(new Uint8Array(JPEG));
      return json({}, 404);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("making designs for the Queue", () => {
  it("builds a filled design in Canva and puts the finished picture on the post", async () => {
    const a = await post("linkedin");
    expect(await makeDesigns(db, ws)).toEqual({ made: 1, working: 0, failed: 0 });

    const sent = calls.find((c) => c.path === "/imports")!;
    expect(sent.headers.authorization).toBe("Bearer at");
    const meta = JSON.parse(sent.headers["import-metadata"]!);
    expect(Buffer.from(meta.title_base64, "base64").toString()).toBe("Trail Notes: LinkedIn");
    expect(meta.mime_type).toContain("presentationml");
    // A PowerPoint file is a zip, which starts with PK.
    expect(Buffer.from(sent.body as Uint8Array).subarray(0, 2).toString()).toBe("PK");

    const after = await load(a.id);
    expect(asset(after, "canva")).toMatchObject({ id: "DAF1", label: "LinkedIn image" });
    const image = asset(after, "image")!;
    expect(image).toMatchObject({ from: "canva", url: `/api/media/${image.id}` });
    const [file] = await db.select().from(media).where(eq(media.id, image.id));
    expect(file).toMatchObject({ size: "design", mime: "image/jpeg", description: words.headline, data: JPEG.toString("base64") });

    // Done means done: the next run leaves it alone.
    calls = [];
    expect(await makeDesigns(db, ws)).toEqual({ made: 0, working: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it("makes a clip's design without bringing a picture back", async () => {
    const a = await draft("tiktok", { kind: "clip", hook: "Hook", caption: "", shots: ["One"], lengthSeconds: 20 }, [{ type: "design", copy: { ...words, points: ["One"] } }]);
    await makeDesigns(db, ws);
    const after = await load(a.id);
    expect(asset(after, "canva")?.id).toBe("DAF1");
    expect(asset(after, "image")).toBeUndefined();
    expect(calls.map((c) => c.path)).toEqual(["/imports"]);
  });

  it("keeps the image a person sent, and still makes the design", async () => {
    const own: ActionAsset = { type: "image", id: "med_own", url: "/api/media/med_own", label: "LinkedIn image" };
    const a = await draft("linkedin", { kind: "post", text: "Hi" }, [{ type: "design", copy: words }, own]);
    await makeDesigns(db, ws);
    const after = await load(a.id);
    expect(asset(after, "image")).toEqual(own);
    expect(asset(after, "canva")).toBeDefined();
  });

  it("does not add a picture to a post a person approves while Canva is working", async () => {
    const a = await post("linkedin");
    answer = async (c) => {
      if (c.path === "/exports") await db.update(actions).set({ status: "approved", decidedBy: "usr_1", decidedAt: NOW }).where(eq(actions.id, a.id));
      return undefined;
    };
    await makeDesigns(db, ws);
    const after = await load(a.id);
    expect(asset(after, "canva")).toBeDefined();
    expect(asset(after, "image")).toBeUndefined();
    expect(await db.select().from(media).where(eq(media.workspaceId, ws.id))).toHaveLength(0);
  });

  it("leaves posts a person already approved alone", async () => {
    await post("linkedin", { status: "approved", decidedBy: "usr_1" });
    expect(await makeDesigns(db, ws)).toEqual({ made: 0, working: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it("picks up a slow job on the next run instead of starting again", async () => {
    const a = await post("linkedin");
    answer = (c) => (c.path === "/imports" && c.method === "POST" ? json({ job: { id: "imp9", status: "in_progress" } }) : undefined);
    expect(await makeDesigns(db, ws, { budgetMs: 0 })).toEqual({ made: 0, working: 1, failed: 0 });
    expect(asset(await load(a.id), "design")?.job).toBe("imp9");

    answer = (c) => (c.path === "/imports/imp9" ? json({ job: { id: "imp9", status: "success", result: { designs: [{ id: "DAF9", urls: { edit_url: "https://www.canva.com/api/design/y/edit" } }] } } }) : undefined);
    calls = [];
    expect(await makeDesigns(db, ws, { budgetMs: 5_000 })).toEqual({ made: 1, working: 0, failed: 0 });
    expect(calls.map((c) => c.path).slice(0, 2)).toEqual(["/imports/imp9", "/exports"]);
    expect(asset(await load(a.id), "canva")?.id).toBe("DAF9");
    expect(asset(await load(a.id), "design")?.job).toBeUndefined();
  });

  it("tries again later when Canva is busy, and says nothing", async () => {
    const a = await post("linkedin");
    answer = (c) => (c.path === "/imports" ? json({ message: "slow down" }, 429) : undefined);
    expect(await makeDesigns(db, ws)).toEqual({ made: 0, working: 1, failed: 0 });
    expect(asset(await load(a.id), "design")?.error).toBeUndefined();
    answer = () => undefined;
    expect((await makeDesigns(db, ws)).made).toBe(1);
  });

  it("stops after a failure that will not fix itself, and says so once", async () => {
    const a = await post("linkedin");
    const b = await post("linkedin");
    answer = (c) => (c.path === "/imports" ? json({ message: "missing scope" }, 403) : undefined);
    expect((await makeDesigns(db, ws)).failed).toBe(2);
    expect(asset(await load(a.id), "design")?.error).toMatch(/Connect Canva again/);
    expect(asset(await load(b.id), "design")?.error).toMatch(/Connect Canva again/);
    calls = [];
    await makeDesigns(db, ws);
    expect(calls).toHaveLength(0);
    const log = await db.select().from(activity).where(and(eq(activity.workspaceId, ws.id), eq(activity.level, "warning")));
    expect(log.filter((l) => l.message.includes("Canva"))).toHaveLength(1);
  });

  it("only takes a picture from Canva itself", async () => {
    const a = await post("linkedin");
    answer = (c) => (c.path === "/exports" ? json({ job: { id: "e", status: "success", urls: ["https://evil.example/a.jpg"] } }) : undefined);
    expect((await makeDesigns(db, ws)).failed).toBe(1);
    expect(asset(await load(a.id), "image")).toBeUndefined();
    expect(calls.some((c) => c.path.includes("evil"))).toBe(false);
  });

  it("does nothing for X posted directly, because that post goes out as text", async () => {
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "x", secrets: { accessToken: "x" }, connected: true });
    await post("x");
    expect(await makeDesigns(db, ws)).toEqual({ made: 0, working: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it("does nothing without Canva", async () => {
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "canva", connected: false });
    await post("linkedin");
    expect(await makeDesigns(db, ws)).toEqual({ made: 0, working: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });
});

describe("the Canva sign in", () => {
  const expired = (accessToken: string) => ({ accessToken, refreshToken: `r-${accessToken}`, expiresAt: Date.now() - 1000 });

  it("saves the new pair, because a refresh token works once", async () => {
    vi.stubEnv("CANVA_CLIENT_ID", "id");
    vi.stubEnv("CANVA_CLIENT_SECRET", "secret");
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "canva", secrets: expired("old") });
    answer = (c) => (c.path === "/oauth/token" ? json({ access_token: "new", refresh_token: "r2", expires_in: 14_400 }) : undefined);
    await post("linkedin");
    expect((await makeDesigns(db, ws)).made).toBe(1);
    expect(calls.find((c) => c.path === "/imports")!.headers.authorization).toBe("Bearer new");
    expect(readSecrets<CanvaSecrets>(await getConnection(db, ws.id, "canva"))).toMatchObject({ accessToken: "new", refreshToken: "r2" });
    vi.unstubAllEnvs();
  });

  it("uses the pair another run just saved when its own refresh comes too late", async () => {
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "canva", secrets: expired("old") });
    await post("linkedin");
    let refreshed: Promise<void> | undefined;
    const fetchBefore = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/oauth/token")) {
        refreshed = upsertConnection(db, { workspaceId: ws.id, integrationId: "canva", secrets: { accessToken: "theirs", refreshToken: "r3", expiresAt: Date.now() + 3_600_000 } });
        await refreshed;
        return json({ message: "invalid_grant" }, 400);
      }
      return fetchBefore(url, init);
    });
    expect((await makeDesigns(db, ws)).made).toBe(1);
    expect(calls.find((c) => c.path === "/imports")!.headers.authorization).toBe("Bearer theirs");
  });

  it("asks to connect again when the sign in is really gone", async () => {
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "canva", secrets: expired("old") });
    const a = await post("linkedin");
    answer = (c) => (c.path === "/oauth/token" ? json({ message: "invalid_grant" }, 400) : undefined);
    expect((await makeDesigns(db, ws)).failed).toBe(1);
    expect(asset(await load(a.id), "design")?.error).toBe("Canva needs to be connected again on the Tools page.");
  });
});

describe("the Queue's own buttons", () => {
  it("makes a design for a draft written before designs existed", async () => {
    const a = await draft("facebook", { kind: "post", text: "Your hiking notes in one place. Try it." }, []);
    expect(await makeDesignNow(db, ws, a)).toMatchObject({ url: "https://www.canva.com/api/design/x/edit" });
    const after = await load(a.id);
    expect(asset(after, "design")?.copy.headline).toBe("Your hiking notes in one place");
    expect(asset(after, "image")?.from).toBe("canva");
  });

  it("brings the changed picture back and drops the old one", async () => {
    const a = await post("linkedin");
    await makeDesigns(db, ws);
    const first = await load(a.id);
    const old = asset(first, "image")!.id;
    calls = [];
    expect((await makeDesignNow(db, ws, first, { again: true })).error).toBeUndefined();
    expect(calls.map((c) => c.path)).toEqual(["/exports", "https://export-download.canva.com/a.jpg"]);
    const after = await load(a.id);
    expect(after.assets.filter((x) => x.type === "image")).toHaveLength(1);
    expect(asset(after, "image")!.id).not.toBe(old);
    expect(await db.select().from(media).where(eq(media.id, old))).toHaveLength(0);
  });

  it("says what to do when Canva is not connected", async () => {
    await upsertConnection(db, { workspaceId: ws.id, integrationId: "canva", connected: false });
    expect(await makeDesignNow(db, ws, await post("linkedin"))).toEqual({ error: "Connect Canva on the Tools page first." });
  });

  it("belongs to a launch that is still there", async () => {
    const a = await post("linkedin");
    expect((await db.select().from(launches).where(eq(launches.id, a.launchId))).length).toBe(1);
    expect(await makeDesignNow(db, ws, { ...a, launchId: "gone" })).toEqual({ error: "This item no longer has a launch." });
  });
});
