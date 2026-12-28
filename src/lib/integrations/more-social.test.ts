import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { validateFields } from "./fields";
import { mastodonPost, mastodonServer } from "./mastodon";
import { revokeSignIn, signInFinish, signInStart } from "./oauth";
import { pinFrom, pinterestBoards, pinterestPin, usablePinterest } from "./pinterest";

/** Mastodon and Pinterest, checked against their official APIs with the network mocked out. */

type Call = { url: string; init: RequestInit; body: unknown };
let calls: Call[] = [];
let replies: Response[] = [];
const reply = (body: unknown, status = 200) => replies.push(new Response(status === 206 ? null : JSON.stringify(body), { status }));

beforeAll(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const raw = init.body;
      const body = typeof raw === "string" ? (raw.startsWith("{") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw))) : raw;
      calls.push({ url: String(url), init, body });
      return replies.shift() ?? new Response("{}");
    }),
  );
});

afterEach(() => {
  calls = [];
  replies = [];
  for (const k of ["PINTEREST_CLIENT_ID", "PINTEREST_CLIENT_SECRET", "PINTEREST_APPROVED", "TIKTOK_CLIENT_ID", "TIKTOK_CLIENT_SECRET"]) delete process.env[k];
});

describe("Mastodon", () => {
  it("reads the server from a host, a link or a handle, and refuses anything private", () => {
    expect(mastodonServer("Mastodon.social")).toBe("mastodon.social");
    expect(mastodonServer("https://hachyderm.io/@otto")).toBe("hachyderm.io");
    expect(mastodonServer("@otto@fosstodon.org")).toBe("fosstodon.org");
    for (const bad of ["localhost", "127.0.0.1", "http://10.0.0.5/", "db.internal", "mastodon.social:8080", "me@evil.com:80", ""]) expect(mastodonServer(bad)).toBeNull();
  });

  it("stores the clean server name", () => {
    const r = validateFields("mastodon", { server: "https://mastodon.social/", accessToken: "tok" });
    expect(r).toEqual({ ok: true, secrets: { server: "mastodon.social", accessToken: "tok" }, label: "mastodon.social" });
    expect(validateFields("mastodon", { server: "localhost", accessToken: "tok" }).ok).toBe(false);
  });

  it("posts once per item and never follows a redirect", async () => {
    reply({ id: "1", url: "https://mastodon.social/@o/1" });
    const r = await mastodonPost({ server: "mastodon.social", accessToken: "t" }, "Hi", { key: "acn_1" });
    expect(calls[0]).toMatchObject({ url: "https://mastodon.social/api/v1/statuses", body: { status: "Hi", visibility: "public" } });
    expect(calls[0]!.init).toMatchObject({ redirect: "error", headers: { authorization: "Bearer t", "idempotency-key": "acn_1" } });
    expect(r.url).toBe("https://mastodon.social/@o/1");
  });

  it("waits for the picture before posting it", async () => {
    reply({ id: "m1" }, 202);
    reply(null, 206);
    reply({ id: "m1", url: "x" });
    reply({ id: "2", url: "https://mastodon.social/@o/2" });
    await mastodonPost({ server: "mastodon.social", accessToken: "t" }, "Look", { key: "k", image: { bytes: Buffer.from("x"), mime: "image/png", alt: "A chart" }, pollMs: 1 });
    expect(calls.map((c) => c.url.replace("https://mastodon.social", ""))).toEqual(["/api/v2/media", "/api/v1/media/m1", "/api/v1/media/m1", "/api/v1/statuses"]);
    expect((calls[0]!.body as FormData).get("description")).toBe("A chart");
    expect(calls[3]!.body).toMatchObject({ "media_ids[]": "m1" });
  });
});

describe("Pinterest", () => {
  it("uses the first line as the title and the link in the text", () => {
    expect(pinFrom("Five launch tips\nSee them at https://ignita.dev/tips.")).toEqual({
      title: "Five launch tips",
      description: "See them at https://ignita.dev/tips.",
      link: "https://ignita.dev/tips",
    });
    expect(pinFrom("One line only")).toEqual({ description: "One line only" });
  });

  it("creates the Pin from the image link", async () => {
    process.env.PINTEREST_APPROVED = "true";
    reply({ id: "5" }, 201);
    const r = await pinterestPin("t", "77", "Tips", { url: "https://ignita.dev/i.jpg", alt: "" });
    expect(calls[0]).toMatchObject({
      url: "https://api.pinterest.com/v5/pins",
      body: { board_id: "77", description: "Tips", media_source: { source_type: "image_url", url: "https://ignita.dev/i.jpg" } },
    });
    expect(r.url).toBe("https://www.pinterest.com/pin/5/");
  });

  it("stays in Pinterest's sandbox until Pinterest approves Ignita", async () => {
    reply({ id: "6" }, 201);
    await pinterestPin("t", "77", "Tips", { url: "https://ignita.dev/i.jpg", alt: "" });
    expect(calls[0]!.url).toBe("https://api-sandbox.pinterest.com/v5/pins");
  });

  it("reads every page of boards, since the sandbox can send empty ones first", async () => {
    reply({ items: [], bookmark: "b 1" });
    reply({ items: [{ id: "2", name: "Launches", privacy: "PUBLIC" }], bookmark: null });
    expect(await pinterestBoards("t")).toEqual([{ id: "2", name: "Launches" }]);
    expect(calls.map((c) => c.url)).toEqual([
      "https://api-sandbox.pinterest.com/v5/boards?page_size=100",
      "https://api-sandbox.pinterest.com/v5/boards?page_size=100&bookmark=b+1",
    ]);
  });

  it("makes a test board when the sandbox has none", async () => {
    process.env.PINTEREST_CLIENT_ID = "p";
    process.env.PINTEREST_CLIENT_SECRET = "s";
    reply({ access_token: "pina", refresh_token: "pinr", expires_in: 2592000 });
    reply({ items: [], bookmark: null });
    reply({ id: "9", name: "Ignita test" }, 201);
    const r = await signInFinish("pinterest", "code", "v");
    expect(calls.map((c) => c.url)).toEqual([
      "https://api-sandbox.pinterest.com/v5/oauth/token",
      "https://api-sandbox.pinterest.com/v5/boards?page_size=100",
      "https://api-sandbox.pinterest.com/v5/boards",
    ]);
    expect(calls[2]!.body).toMatchObject({ name: "Ignita test", privacy: "PUBLIC" });
    expect(r).toMatchObject({ label: "Board: Ignita test", secrets: { sandbox: true, boardId: "9" } });
  });

  it("asks for a new sign in when the saved one belongs to the other side", () => {
    const saved = { accessToken: "a", boardId: "1", boardName: "B" };
    expect(() => usablePinterest(saved)).toThrow(/Sign in to Pinterest again/);
    expect(usablePinterest({ ...saved, sandbox: true })).toMatchObject({ boardId: "1" });
    process.env.PINTEREST_APPROVED = "true";
    expect(() => usablePinterest({ ...saved, sandbox: true })).toThrow(/Sign in to Pinterest again/);
    expect(usablePinterest(saved)).toMatchObject({ boardId: "1" });
  });

  it("signs in and starts on the first public board", async () => {
    process.env.PINTEREST_APPROVED = "true";
    process.env.PINTEREST_CLIENT_ID = "p";
    process.env.PINTEREST_CLIENT_SECRET = "s";
    const start = new URL(signInStart("pinterest").url);
    expect(start.origin + start.pathname).toBe("https://www.pinterest.com/oauth/");
    expect(start.searchParams.get("scope")).toBe("boards:read,pins:read,pins:write,boards:write");
    reply({ access_token: "pina", refresh_token: "pinr", expires_in: 2592000 });
    reply({ items: [{ id: "1", name: "Secret", privacy: "SECRET" }, { id: "2", name: "Launches", privacy: "PUBLIC" }] });
    const r = await signInFinish("pinterest", "code", "v");
    expect(calls[0]!.init.headers).toMatchObject({ authorization: `Basic ${Buffer.from("p:s").toString("base64")}` });
    expect(r).toMatchObject({ label: "Board: Launches", secrets: { accessToken: "pina", refreshToken: "pinr", boardId: "2" } });
  });

  it("says why a sign in could not be used", async () => {
    process.env.PINTEREST_APPROVED = "true";
    process.env.PINTEREST_CLIENT_ID = "p";
    process.env.PINTEREST_CLIENT_SECRET = "s";
    reply({ access_token: "pina" });
    reply({ items: [{ id: "1", name: "Secret", privacy: "SECRET" }] });
    await expect(signInFinish("pinterest", "code", "v")).rejects.toMatchObject({ code: "pinterest_no_board" });
    reply({ access_token: "pina" });
    reply({ code: 29, message: "Not allowed" }, 403);
    await expect(signInFinish("pinterest", "code", "v")).rejects.toMatchObject({ code: "pinterest_blocked" });
  });
});

describe("disconnecting", () => {
  it("takes TikTok access back, and carries on when TikTok does not answer", async () => {
    process.env.TIKTOK_CLIENT_ID = "ck";
    process.env.TIKTOK_CLIENT_SECRET = "cs";
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    reply({ error: "x" }, 500);
    await revokeSignIn("tiktok", { accessToken: "a" });
    expect(calls[0]).toMatchObject({ url: "https://open.tiktokapis.com/v2/oauth/revoke/", body: { client_key: "ck", client_secret: "cs", token: "a" } });
    quiet.mockRestore();
  });
});
