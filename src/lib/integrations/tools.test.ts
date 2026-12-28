import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Launch, Task } from "../db/schema";
import { CATALOG } from "./catalog";
import { postDiscord, postSlack, postTeams, postTelegram } from "./chat";
import { validateFields } from "./fields";
import { requestJson } from "./http";
import { plausibleVisitors, stripeNewCustomers } from "./metrics";
import { postizPublish } from "./postiz";
import { linearCreateIssues, notionPublish } from "./prep";
import { blueskyPost, devtoDraft, mailchimpDraft, resendSend } from "./publish";

/**
 * Every tool you connect by pasting a key or link, checked against each
 * service's API docs with the network mocked out.
 */

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];
let replies: Array<() => Response> = [];

const reply = (body: unknown, status = 200) =>
  replies.push(() => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const empty = (status: number) => replies.push(() => new Response(null, { status }));

beforeAll(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      let body: unknown = init.body;
      if (typeof body === "string") {
        try {
          body = JSON.parse(body);
        } catch {
          // form or plain text
        }
      }
      calls.push({ url: String(url), method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string>, body });
      const next = replies.shift();
      return next ? next() : new Response("{}");
    }),
  );
});

afterEach(() => {
  calls = [];
  replies = [];
});

const launch = {
  name: "Ignita",
  product: "x".repeat(5000),
  audience: "SaaS founders",
  goal: "100 signups",
  launchDate: "2026-12-21",
  checklist: [{ id: "c1", label: "Record the demo", done: false }],
} as unknown as Launch;

const task = (i: number) =>
  ({ status: "pending", dueDate: "2026-12-20", dueTime: "09:00", channel: "x", title: `Post ${i}`, brief: "Tease the launch" }) as unknown as Task;

describe("Chat tools", () => {
  it("Slack posts text and accepts its plain ok reply", async () => {
    reply("ok");
    await postSlack("https://hooks.slack.com/services/T0/B0/abc", "Hello");
    expect(calls[0]).toMatchObject({ url: "https://hooks.slack.com/services/T0/B0/abc", method: "POST", body: { text: "Hello" } });
  });

  it("Slack errors come back readable", async () => {
    reply("invalid_token", 403);
    await expect(postSlack("https://hooks.slack.com/services/T0/B0/abc", "Hi")).rejects.toThrow("Slack returned 403. invalid_token");
  });

  it("Discord caps posts at 2,000 characters and accepts an empty 204", async () => {
    empty(204);
    await postDiscord("https://discord.com/api/webhooks/1/abc", "y".repeat(2500));
    expect((calls[0]!.body as { content: string }).content).toHaveLength(2000);
  });

  it("Teams sends an Adaptive Card and accepts an empty 202", async () => {
    empty(202);
    await postTeams("https://default1.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/a/triggers/manual/paths/invoke?sig=s", "Hi");
    const body = calls[0]!.body as { type: string; attachments: Array<{ contentType: string; content: { type: string; body: Array<{ text: string }> } }> };
    expect(body.type).toBe("message");
    expect(body.attachments[0]!.contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(body.attachments[0]!.content.type).toBe("AdaptiveCard");
    expect(body.attachments[0]!.content.body[0]!.text).toBe("Hi");
  });

  it("Telegram sends to the chat and shows its error text", async () => {
    reply({ ok: true, result: { message_id: 7 } });
    expect(await postTelegram("123:abc", "@ignita", "Hi")).toEqual({ messageId: 7 });
    expect(calls[0]).toMatchObject({ url: "https://api.telegram.org/bot123:abc/sendMessage", body: { chat_id: "@ignita", text: "Hi" } });

    reply({ ok: false, error_code: 400, description: "Bad Request: chat not found" }, 400);
    await expect(postTelegram("123:abc", "@nope", "Hi")).rejects.toThrow("Telegram returned 400. Bad Request: chat not found");
  });
});

describe("Publishing tools", () => {
  it("Bluesky signs in, posts, and makes links clickable by byte position", async () => {
    reply({ accessJwt: "jwt", did: "did:plc:abc", handle: "otto.bsky.social" });
    reply({ uri: "at://did:plc:abc/app.bsky.feed.post/3k", cid: "c" });
    const res = await blueskyPost("otto.bsky.social", "app-pass", "🚀 Try https://ignita.dev now");
    expect(calls[0]).toMatchObject({ url: "https://bsky.social/xrpc/com.atproto.server.createSession", body: { identifier: "otto.bsky.social", password: "app-pass" } });
    expect(calls[1]!.headers.authorization).toBe("Bearer jwt");
    const record = (calls[1]!.body as { repo: string; record: { facets: Array<{ index: { byteStart: number; byteEnd: number } }> } }).record;
    expect(record.facets[0]!.index).toEqual({ byteStart: 9, byteEnd: 27 });
    expect(res.url).toBe("https://bsky.app/profile/otto.bsky.social/post/3k");
  });

  it("Resend sends from your domain with a clean recipient and subject", async () => {
    reply({ id: "em_1" });
    await resendSend({ apiKey: "re_x", from: "Otto <otto@ignita.dev>" }, { kind: "email", to: "mia@example.com", toName: "Mia <Chen>", subject: "Hi\nthere", body: "Body" });
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    expect(calls[0]!.headers.authorization).toBe("Bearer re_x");
    expect(calls[0]!.body).toEqual({ from: "Otto <otto@ignita.dev>", to: ["Mia Chen <mia@example.com>"], subject: "Hi there", text: "Body" });
  });

  it("DEV saves an unpublished draft with up to 4 clean tags", async () => {
    reply({ id: 1, url: "https://dev.to/otto/x" });
    await devtoDraft("key", { kind: "article", title: "T", body: "B", tags: ["Product Hunt", "AI", "SaaS", "launch", "extra"] });
    expect(calls[0]!.headers["api-key"]).toBe("key");
    expect(calls[0]!.body).toEqual({ article: { title: "T", body_markdown: "B", published: false, tags: ["producthunt", "ai", "saas", "launch"] } });
  });

  it("Mailchimp creates the campaign in your data center, then fills in the content", async () => {
    reply({ id: "c1", web_id: 42 });
    reply({});
    const res = await mailchimpDraft(
      { apiKey: "abc-us21", audienceId: "aud1", fromName: "Otto", replyTo: "otto@ignita.dev" },
      { kind: "newsletter", subject: "S", previewText: "P", body: "Hello https://ignita.dev" },
      "Launch",
    );
    expect(calls[0]!.url).toBe("https://us21.api.mailchimp.com/3.0/campaigns");
    expect(calls[0]!.headers.authorization).toBe(`Basic ${Buffer.from("launchagent:abc-us21").toString("base64")}`);
    expect(calls[0]!.body).toMatchObject({ type: "regular", recipients: { list_id: "aud1" }, settings: { subject_line: "S", reply_to: "otto@ignita.dev" } });
    expect(calls[1]).toMatchObject({ url: "https://us21.api.mailchimp.com/3.0/campaigns/c1/content", method: "PUT" });
    expect((calls[1]!.body as { html: string }).html).toContain('<a href="https://ignita.dev">');
    expect(res.url).toBe("https://us21.admin.mailchimp.com/campaigns/edit?id=42");
  });
});

describe("Planning tools", () => {
  it("Notion makes a page under the linked page within Notion's limits", async () => {
    reply({ url: "https://www.notion.so/plan" });
    await notionPublish(
      { token: "ntn_x", parentPage: "https://www.notion.so/otto/Launches-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d?pvs=4" },
      launch,
      Array.from({ length: 150 }, (_, i) => task(i)),
    );
    expect(calls[0]!.headers).toMatchObject({ authorization: "Bearer ntn_x", "notion-version": "2022-06-28" });
    const body = calls[0]!.body as { parent: { page_id: string }; children: Array<Record<string, { rich_text?: Array<{ text: { content: string } }> }>> };
    expect(body.parent.page_id).toBe("1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d");
    expect(body.children).toHaveLength(100);
    const longest = Math.max(...body.children.flatMap((b) => Object.values(b).flatMap((v) => (typeof v === "object" && v?.rich_text ? v.rich_text.map((r) => r.text.content.length) : []))));
    expect(longest).toBeLessThanOrEqual(2000);
  });

  it("Linear uses a personal key as is and creates issues in the chosen team", async () => {
    reply({ data: { teams: { nodes: [{ id: "t1", key: "ENG", name: "Eng" }, { id: "t2", key: "MKT", name: "Marketing" }] } } });
    reply({ data: { issueCreate: { success: true, issue: { url: "https://linear.app/i/1" } } } });
    const res = await linearCreateIssues({ apiKey: "lin_api_x", teamKey: "mkt" }, launch, [{ id: "c1", label: "Record the demo", done: false }]);
    expect(calls[0]!.headers.authorization).toBe("lin_api_x");
    expect((calls[1]!.body as { variables: { input: { teamId: string; dueDate: string } } }).variables.input).toMatchObject({ teamId: "t2", dueDate: "2026-12-21" });
    expect(res).toEqual({ created: 1, url: "https://linear.app/i/1" });
  });

  it("Linear signed in with OAuth sends a Bearer token and shows GraphQL errors", async () => {
    reply({ errors: [{ message: "Authentication required, not authenticated" }] }, 400);
    await expect(linearCreateIssues({ accessToken: "tok" }, launch, [])).rejects.toThrow("Linear returned 400. Authentication required, not authenticated");
    expect(calls[0]!.headers.authorization).toBe("Bearer tok");
  });
});

describe("Postiz", () => {
  it("posts to the matching account with the raw key and the provider settings", async () => {
    reply([{ id: "i1", name: "Otto", identifier: "x" }]);
    reply([{ postId: "p1", integration: "i1" }]);
    const res = await postizPublish({ apiKey: "pz_1" }, "x", { kind: "post", text: "Hi" });
    expect(calls[0]).toMatchObject({ url: "https://api.postiz.com/public/v1/integrations", method: "GET" });
    expect(calls[0]!.headers.authorization).toBe("pz_1");
    expect(calls[1]!.body).toMatchObject({
      type: "now",
      shortLink: false,
      tags: [],
      posts: [{ integration: { id: "i1" }, value: [{ content: "Hi", image: [] }], settings: { __type: "x", who_can_reply_post: "everyone" } }],
    });
    expect(res?.externalId).toBe("p1");
  });

  it("returns nothing when Postiz has no account for that channel", async () => {
    reply([{ id: "i2", identifier: "bluesky" }]);
    expect(await postizPublish({ apiKey: "pz_2" }, "x", { kind: "post", text: "Hi" })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("saves video clips as drafts with every required TikTok setting", async () => {
    reply([{ id: "i3", identifier: "tiktok" }]);
    reply([{ postId: "p3", integration: "i3" }]);
    await postizPublish({ apiKey: "pz_3" }, "tiktok", { kind: "clip", hook: "Hook", caption: "Caption", shots: [], lengthSeconds: 20 });
    const body = calls[1]!.body as { type: string; posts: Array<{ settings: Record<string, unknown> }> };
    expect(body.type).toBe("draft");
    expect(Object.keys(body.posts[0]!.settings)).toEqual(
      expect.arrayContaining(["privacy_level", "duet", "stitch", "comment", "autoAddMusic", "brand_content_toggle", "brand_organic_toggle", "content_posting_method"]),
    );
  });
});

describe("Postiz videos", () => {
  const clip = { kind: "clip" as const, hook: "Hook", caption: "Caption", shots: [], lengthSeconds: 20, videoUrl: "https://cdn.example.com/v.mp4" };

  it("publishes a TikTok clip with the choices the person made", async () => {
    reply([{ id: "i4", name: "Otto", identifier: "tiktok" }]);
    reply({ id: "v1", path: "https://uploads.postiz.com/v.mp4" });
    reply([{ postId: "p4", integration: "i4" }]);
    const r = await postizPublish({ apiKey: "pz_4" }, "tiktok", { ...clip, tiktok: { privacy: "PUBLIC_TO_EVERYONE", comment: true } });
    expect(calls[1]).toMatchObject({ url: "https://api.postiz.com/public/v1/upload-from-url", body: { url: clip.videoUrl } });
    expect(calls[2]!.body).toMatchObject({
      type: "now",
      posts: [{ value: [{ content: "Caption", image: [{ id: "v1", path: "https://uploads.postiz.com/v.mp4" }] }], settings: { privacy_level: "PUBLIC_TO_EVERYONE", comment: true, duet: false } }],
    });
    expect(r?.note).toMatch(/^Video sent to Otto on tiktok/);
  });

  it("keeps a TikTok clip as a private draft when nobody picked who can see it", async () => {
    reply([{ id: "i5", identifier: "tiktok" }]);
    reply([{ postId: "p5", integration: "i5" }]);
    await postizPublish({ apiKey: "pz_5" }, "tiktok", clip);
    expect(calls[1]!.body).toMatchObject({ type: "draft", posts: [{ settings: { privacy_level: "SELF_ONLY" } }] });
  });

  it("does not post anything when the video could not be fetched", async () => {
    reply([{ id: "i6", identifier: "youtube" }]);
    reply({ message: "Bad file" }, 400);
    await expect(postizPublish({ apiKey: "pz_6" }, "youtube", clip)).rejects.toThrow(/direct link to an MP4/);
    expect(calls).toHaveLength(2);
  });
});

describe("Results tools", () => {
  it("Stripe counts new customers across pages", async () => {
    reply({ data: [{ id: "c1" }, { id: "c2" }], has_more: true });
    reply({ data: [{ id: "c3" }], has_more: false });
    expect(await stripeNewCustomers("rk_live_x", new Date("2026-12-01T00:00:00Z"))).toBe(3);
    expect(calls[1]!.url).toContain("starting_after=c2");
    expect(calls[0]!.headers.authorization).toBe("Bearer rk_live_x");
  });

  it("Plausible asks the v2 Stats API for unique visitors", async () => {
    reply({ results: [{ metrics: [123], dimensions: [] }] });
    expect(await plausibleVisitors("key", "ignita.dev", "2026-12-01", "2026-12-12")).toBe(123);
    expect(calls[0]).toMatchObject({
      url: "https://plausible.io/api/v2/query",
      body: { site_id: "ignita.dev", metrics: ["visitors"], date_range: ["2026-12-01", "2026-12-12"] },
    });
  });

  it("automation webhooks may answer with plain text", async () => {
    reply("Accepted");
    await expect(requestJson("Automation webhook", "https://hook.eu2.make.com/abc", { body: { event: "item.sent" } })).resolves.toBeUndefined();
  });
});

describe("Connecting with a pasted key or link", () => {
  const ok = (id: Parameters<typeof validateFields>[0], v: Record<string, string>) => validateFields(id, v).ok;

  it("accepts the links each service hands out", () => {
    expect(ok("slack", { url: "https://hooks.slack.com/services/T0/B0/xyz" })).toBe(true);
    expect(ok("teams", { url: "https://default12.ab.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/a/triggers/manual/paths/invoke?sig=x" })).toBe(true);
    expect(ok("teams", { url: "https://prod-12.westus.logic.azure.com:443/workflows/a/triggers/manual/paths/invoke?sig=x" })).toBe(true);
    expect(ok("discord", { url: "https://discord.com/api/webhooks/1/abc" })).toBe(true);
    for (const url of ["https://hooks.zapier.com/hooks/catch/1/abc", "https://hook.eu2.make.com/abc", "https://otto.app.n8n.cloud/webhook/abc", "https://eo1.m.pipedream.net"]) {
      expect(ok("automation", { url })).toBe(true);
    }
  });

  it("refuses links from anywhere else", () => {
    expect(ok("slack", { url: "https://example.com/hook" })).toBe(false);
    expect(ok("discord", { url: "http://discord.com/api/webhooks/1/abc" })).toBe(false);
  });

  it("links every key and webhook field to the page where you get it", () => {
    for (const meta of Object.values(CATALOG)) {
      if (meta.connect.type !== "fields") continue;
      for (const field of meta.connect.fields.filter((f) => f.secret)) {
        expect(field.links?.length, `${meta.name}: ${field.label}`).toBeGreaterThan(0);
        for (const link of field.links ?? []) expect(link.href).toMatch(/^https:\/\//);
      }
    }
  });

  it("checks the shape of keys before saving", () => {
    expect(ok("telegram", { botToken: "123456789:AAHfiqksKZ8WmR2zSjiQ7_v4TMAKdiHm9T0", chatId: "@ignita" })).toBe(true);
    expect(ok("telegram", { botToken: "123456789:AAHfiqksKZ8WmR2zSjiQ7_v4TMAKdiHm9T0", chatId: "-1001234567890" })).toBe(true);
    expect(ok("mailchimp", { apiKey: "abc", audienceId: "a", fromName: "Otto", replyTo: "otto@ignita.dev" })).toBe(false);
    expect(ok("mailchimp", { apiKey: "abc-us21", audienceId: "a", fromName: "Otto", replyTo: "otto@ignita.dev" })).toBe(true);
    expect(ok("notion", { token: "ntn_x", parentPage: "https://www.notion.so/Launches-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d" })).toBe(true);
    expect(ok("stripe", { apiKey: "rk_live_abc" })).toBe(true);
    expect(ok("stripe", { apiKey: "pk_live_abc" })).toBe(false);
    expect(ok("plausible", { apiKey: "k", siteId: "ignita.dev" })).toBe(true);
    expect(ok("resend", { apiKey: "re_x", from: "Otto <otto@ignita.dev>" })).toBe(true);
    const bsky = validateFields("bluesky", { handle: "@otto.bsky.social", appPassword: "abcd-efgh-ijkl-mnop" });
    expect(bsky.ok && bsky.secrets.handle).toBe("otto.bsky.social");
  });
});
