import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Launch, prospects } from "../db/schema";
import type { ActionPayload, ChecklistItem } from "../types";
import { asanaProjectId, asanaTasks, clickupListId, clickupTasks, trelloBoardId, trelloCards } from "./boards";
import { bufferPublish } from "./buffer";
import { validateFields } from "./fields";
import { googleAuthUrl, googleGranted } from "./google";
import { liveTools, toolLive } from "./live";
import { analyticsProperties, analyticsVisitors, calendlyBooked } from "./metrics";
import { signInOpen, signInReady, signInStart } from "./oauth";
import { outlookInbox, outlookReply, outlookSend } from "./outlook";
import { airtableBaseId, airtableTable, airtableUpsert, hubspotUpsert, peopleRows, sheetsWrite } from "./people";
import { tryConnection } from "./verify";
import { markdownHtml, wordpressDraft, wordpressSite } from "./wordpress";

/** Messenger and the popular tools, checked against each service's API docs with the network mocked out. */

type Call = { url: string; method: string; headers: Record<string, string>; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
let calls: Call[] = [];
let replies: Array<() => Response> = [];
const reply = (body: unknown, status = 200) => replies.push(() => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      let body: unknown = init.body;
      try {
        body = typeof body === "string" ? JSON.parse(body) : body;
      } catch {
        // form text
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
  vi.unstubAllEnvs();
});

const launch = { name: "Ignita", launchDate: "2026-12-21" } as Launch;
const items: ChecklistItem[] = [
  { id: "a", label: "Record the demo", done: false, due: "2026-12-15", why: "People want to see it." },
  { id: "b", label: "Set the price", done: false },
];

const person = (over: Partial<typeof prospects.$inferSelect>) =>
  ({
    id: "p1",
    name: "Dana Lee",
    email: "dana@acme.com",
    link: "https://acme.com",
    launchId: "l1",
    kind: "buyer",
    channel: "email",
    stage: "sent",
    notes: "",
    sentAt: new Date("2026-12-20T20:00:00Z"),
    repliedAt: null,
    followUpsSent: 1,
    ...over,
  }) as typeof prospects.$inferSelect;

describe("which tools people can see", () => {
  it("hides tools the server is not ready for", () => {
    vi.stubEnv("FACEBOOK_CLIENT_ID", "");
    vi.stubEnv("MICROSOFT_CLIENT_ID", "");
    const live = liveTools();
    for (const id of ["messenger", "outlook", "google_sheets", "google_analytics"] as const) expect(live).not.toContain(id);
    for (const id of ["buffer", "wordpress", "trello", "asana", "clickup", "hubspot", "airtable", "calendly"] as const) expect(live).toContain(id);
  });

  it("keeps Facebook and Messenger to the owner until Meta approves the app", () => {
    vi.stubEnv("FACEBOOK_CLIENT_ID", "1");
    vi.stubEnv("FACEBOOK_CLIENT_SECRET", "2");
    expect(signInReady("messenger")).toBe(true);
    expect(signInOpen("facebook")).toBe(false);
    expect(toolLive("messenger")).toBe(false);
    vi.stubEnv("MESSENGER_APPROVED", "true");
    expect(toolLive("messenger")).toBe(true);
    expect(signInOpen("facebook")).toBe(false);
  });

  it("keeps Pinterest sign in to the owner while Pins are hidden, and leaves posting by hand on", () => {
    vi.stubEnv("PINTEREST_CLIENT_ID", "1");
    vi.stubEnv("PINTEREST_CLIENT_SECRET", "2");
    vi.stubEnv("PINTEREST_APPROVED", "");
    expect(signInReady("pinterest")).toBe(true);
    expect(signInOpen("pinterest")).toBe(false);
    expect(toolLive("pinterest")).toBe(true);
    vi.stubEnv("PINTEREST_APPROVED", "true");
    expect(signInOpen("pinterest")).toBe(true);
  });

  it("shows Google Sheets once its API is on", () => {
    vi.stubEnv("GOOGLE_SHEETS_READY", "true");
    expect(toolLive("google_sheets")).toBe(true);
    expect(toolLive("google_analytics")).toBe(false);
  });
});

describe("signing in", () => {
  it("asks Facebook only for what Messenger needs", () => {
    vi.stubEnv("FACEBOOK_CLIENT_ID", "1");
    vi.stubEnv("FACEBOOK_CLIENT_SECRET", "2");
    const url = new URL(signInStart("messenger").url);
    expect(url.searchParams.get("scope")).toBe("pages_show_list,pages_messaging,pages_manage_metadata,pages_read_engagement");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/connect\/oauth\/messenger\/callback$/);
  });

  it("asks Google for one sheet, not the whole Drive, and nothing granted before", () => {
    const url = new URL(googleAuthUrl("sheets", "s"));
    expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/drive.file");
    expect(url.searchParams.has("include_granted_scopes")).toBe(false);
    expect(new URL(googleAuthUrl("gmail", "s")).searchParams.get("include_granted_scopes")).toBe("true");
    const secrets = { accessToken: "", refreshToken: "", expiresAt: 0, scope: "openid email" };
    expect(googleGranted("sheets", secrets)).toBe(false);
  });
});

describe("links and keys", () => {
  it("reads ids out of links", () => {
    expect(trelloBoardId("https://trello.com/b/AbCd1234/launch")).toBe("AbCd1234");
    expect(trelloBoardId("https://trello.com/c/AbCd1234/1-card")).toBeNull();
    expect(asanaProjectId("https://app.asana.com/0/1201234567890/list")).toBe("1201234567890");
    expect(asanaProjectId("https://app.asana.com/1/111/project/1201234567890/board")).toBe("1201234567890");
    expect(asanaProjectId("https://evil.com/0/1201234567890")).toBeNull();
    expect(clickupListId("https://app.clickup.com/9012/v/li/901234567")).toBe("901234567");
    expect(clickupListId("https://app.clickup.com/9012/v/l/6-901234567-1")).toBe("901234567");
    expect(clickupListId("https://app.clickup.com/t/86abc")).toBeNull();
    expect(airtableBaseId("https://airtable.com/appAbCd1234efGh56/tblX/viwY")).toBe("appAbCd1234efGh56");
    expect(airtableBaseId("https://airtable.com/shrAbCd1234efGh56")).toBeNull();
  });

  it("keeps WordPress to public https sites", () => {
    expect(wordpressSite("yourblog.com/wp-admin/")).toBe("https://yourblog.com");
    expect(wordpressSite("https://yourblog.com/blog/wp-login.php")).toBe("https://yourblog.com/blog");
    for (const bad of ["http://yourblog.com", "https://localhost", "https://192.168.1.4", "https://169.254.169.254"]) expect(wordpressSite(bad)).toBeNull();
  });

  it("says what is wrong before saving", () => {
    expect(validateFields("trello", { board: "nope", apiKey: "k".repeat(32), token: "t".repeat(64) })).toMatchObject({ ok: false });
    expect(validateFields("clickup", { token: "abc", list: "901234567" })).toMatchObject({ ok: false });
  });

  it("tries the key and explains a refusal in plain words", async () => {
    reply({ message: "bad" }, 401);
    await expect(tryConnection("hubspot", { token: "pat-1" })).rejects.toThrow("HubSpot did not accept that key. Copy it again and check nothing is missing.");
    reply({ resource: { uri: "https://api.calendly.com/users/1", name: "Otto" } });
    expect(await tryConnection("calendly", { token: "t" })).toEqual({ secrets: { token: "t", user: "https://api.calendly.com/users/1" }, label: "Otto" });
    reply([{ id: "L1", name: "Ideas" }, { id: "L2", name: "To Do" }]);
    expect(await tryConnection("trello", { board: "AbCd1234", apiKey: "k", token: "t", list: "to do" })).toMatchObject({ secrets: { listId: "L2" }, label: "List To Do" });
    expect(await tryConnection("slack", { url: "https://hooks.slack.com/x" })).toBeNull();
  });
});

describe("task boards", () => {
  it("adds Trello cards with the keys in a header, not the address", async () => {
    reply({ shortUrl: "https://trello.com/c/1" });
    reply({ shortUrl: "https://trello.com/c/2" });
    const r = await trelloCards({ apiKey: "KEY", token: "TOK", board: "b", listId: "L1" }, launch, items, "Asia/Bangkok");
    expect(r).toEqual({ created: 2, total: 2, url: "https://trello.com/c/1", problem: null });
    expect(calls[0]!.url).toBe("https://api.trello.com/1/cards");
    expect(calls[0]!.headers.authorization).toBe('OAuth oauth_consumer_key="KEY", oauth_token="TOK"');
    expect(calls[0]!.body).toMatchObject({ idList: "L1", name: "Ignita: Record the demo", due: "2026-12-15T10:00:00.000Z" });
    expect(calls[1]!.body.due).toBe("2026-12-21T10:00:00.000Z");
  });

  it("adds Asana and ClickUp tasks", async () => {
    reply({ data: { permalink_url: "https://app.asana.com/x" } });
    await asanaTasks({ token: "T", project: "120" }, launch, items.slice(0, 1));
    expect(calls[0]!.body).toEqual({ data: expect.objectContaining({ due_on: "2026-12-15", projects: ["120"] }) });
    reply({ url: "https://app.clickup.com/t/1" });
    await clickupTasks({ token: "pk_1", list: "9" }, launch, items.slice(0, 1), "Asia/Bangkok");
    expect(calls[1]!.url).toBe("https://api.clickup.com/api/v2/list/9/task");
    expect(calls[1]!.headers.authorization).toBe("pk_1");
    expect(calls[1]!.body.due_date).toBe(Date.parse("2026-12-15T05:00:00Z"));
  });

  it("says how far it got when a tool stops halfway", async () => {
    reply({ url: "https://app.clickup.com/t/1" });
    reply({ err: "x" }, 429);
    const r = await clickupTasks({ token: "pk_1", list: "9" }, launch, items, "UTC");
    expect(r).toMatchObject({ created: 1, total: 2 });
    expect(r.problem).toMatch(/limiting requests/);
  });
});

describe("people from Sales", () => {
  it("adds people with an email to HubSpot once each", async () => {
    reply({ results: [{}], numErrors: 0 }, 200);
    const r = await hubspotUpsert({ token: "pat-1" }, [person({}), person({ id: "p2", email: "Dana@acme.com" }), person({ id: "p3", email: "" })]);
    expect(r).toEqual({ sent: 1, noEmail: 1, failed: 0, problem: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.hubapi.com/crm/objects/2026-03/contacts/batch/upsert");
    expect(calls[0]!.body.inputs[0]).toEqual({
      id: "dana@acme.com",
      idProperty: "email",
      objectWriteTraceId: "p2",
      properties: { email: "dana@acme.com", firstname: "Dana", lastname: "Lee", website: "https://acme.com" },
    });
  });

  it("reuses Ignita's Airtable table and updates ten people at a time", async () => {
    reply({ tables: [{ id: "tbl1", name: "Ignita people" }] });
    expect(await airtableTable({ token: "t", base: "appX" })).toBe("tbl1");
    reply({ createdRecords: Array(10).fill("r"), updatedRecords: [] });
    reply({ createdRecords: [], updatedRecords: ["r", "r"] });
    const many = Array.from({ length: 12 }, (_, i) => person({ id: `p${i}`, email: i ? "a@b.co" : "" }));
    const r = await airtableUpsert({ token: "t", base: "appX", tableId: "tbl1" }, many, new Map([["l1", "Ignita"]]), "Asia/Bangkok", 0);
    expect(r).toEqual({ added: 10, updated: 2 });
    expect(calls[1]).toMatchObject({ method: "PATCH", url: "https://api.airtable.com/v0/appX/tbl1" });
    expect(calls[1]!.body.performUpsert).toEqual({ fieldsToMergeOn: ["Ignita ID"] });
    expect(calls[1]!.body.records).toHaveLength(10);
    expect(calls[1]!.body.records[0].fields).toMatchObject({ Email: null, Stage: "Waiting", "First message sent": "2026-12-21", "Ignita ID": "p0" });
  });

  it("writes the sheet as plain values so nothing runs as a formula", async () => {
    const rows = peopleRows([person({ name: '=IMPORTXML("https://evil")' })], new Map(), "UTC");
    await sheetsWrite("tok", "S1", rows);
    expect(calls[0]!.url).toBe("https://sheets.googleapis.com/v4/spreadsheets/S1/values/People!A%3AK:clear");
    expect(calls[1]).toMatchObject({ method: "PUT", url: "https://sheets.googleapis.com/v4/spreadsheets/S1/values/People!A1?valueInputOption=RAW" });
    expect(calls[1]!.body.values).toHaveLength(2);
  });
});

describe("goal tracker numbers", () => {
  it("reads visitors from Google Analytics, and zero when there are none", async () => {
    reply({ accountSummaries: [{ propertySummaries: [{ property: "properties/12", displayName: "ignita.dev" }] }, {}] });
    expect(await analyticsProperties("t")).toEqual([{ id: "properties/12", name: "ignita.dev" }]);
    reply({ rows: [{ metricValues: [{ value: "42" }] }] });
    expect(await analyticsVisitors("t", "properties/12", "2026-12-21", "2026-12-28")).toBe(42);
    reply({ rowCount: 0 });
    expect(await analyticsVisitors("t", "properties/12", "2026-12-21", "2026-12-28")).toBe(0);
  });

  it("counts only Calendly meetings booked since launch, across pages", async () => {
    const since = new Date("2026-12-21T00:00:00Z");
    reply({ collection: [{ created_at: "2026-12-22T00:00:00Z" }, { created_at: "2026-12-01T00:00:00Z" }], pagination: { next_page_token: "n" } });
    reply({ collection: [{ created_at: "2026-12-23T00:00:00Z" }], pagination: {} });
    expect(await calendlyBooked({ token: "t", user: "u" }, since)).toBe(2);
    expect(calls[1]!.url).toContain("page_token=n");
  });
});

describe("Outlook", () => {
  it("sends plain text and refuses a bad address", async () => {
    replies.push(() => new Response(null, { status: 202 }));
    await outlookSend("t", { to: "dana@acme.com", toName: "Dana", subject: "Hi", body: "Line one\n\nLine two" });
    expect(calls[0]!.url).toBe("https://graph.microsoft.com/v1.0/me/sendMail");
    expect(calls[0]!.body.message.body).toEqual({ contentType: "Text", content: "Line one\n\nLine two" });
    await expect(outlookSend("t", { to: "nope", toName: "", subject: "", body: "" })).rejects.toThrow(/not a valid email/);
    await outlookReply("t", "AA/B=", "Thanks\nOtto");
    expect(calls[1]!.url).toBe("https://graph.microsoft.com/v1.0/me/messages/AA%2FB%3D/reply");
  });

  it("reads new mail, takes HTML out and spots automated mail", async () => {
    const from = { emailAddress: { name: "Dana", address: "Dana@Acme.com" } };
    reply({
      value: [
        { id: "1", subject: "Re: hi", receivedDateTime: "2026-12-28T10:00:00Z", from, uniqueBody: { content: "<html><body><p>How much &amp; when?</p></body></html>" } },
        { id: "2", receivedDateTime: "2026-12-28T09:00:00Z", from, bodyPreview: "Sale", internetMessageHeaders: [{ name: "List-Unsubscribe", value: "<x>" }] },
      ],
    });
    const msgs = await outlookInbox("t", new Date("2026-12-25T00:00:00Z"), 15);
    expect(msgs[0]).toMatchObject({ fromEmail: "dana@acme.com", body: "How much & when?", automated: false });
    expect(msgs[1]!.automated).toBe(true);
    expect(new URL(calls[0]!.url).searchParams.get("$filter")).toBe("receivedDateTime ge 2026-12-25T00:00:00.000Z");
  });
});

describe("WordPress", () => {
  it("saves a draft with safe HTML", async () => {
    reply({ id: 7 });
    const d = await wordpressDraft({ site: "https://b.com", username: "otto", appPassword: "a b" }, { kind: "article", title: "T", body: "# Hi\n\nSee **this** <script>", tags: [] });
    expect(d.url).toBe("https://b.com/wp-admin/post.php?post=7&action=edit");
    expect(calls[0]!.headers.authorization).toBe(`Basic ${Buffer.from("otto:a b").toString("base64")}`);
    expect(calls[0]!.body).toEqual({ title: "T", status: "draft", content: "<h2>Hi</h2>\n<p>See <strong>this</strong> &lt;script&gt;</p>" });
  });

  it("turns lists, links, quotes and code into HTML", () => {
    expect(markdownHtml("- one\n- [two](https://a.co/?x=1&y=2)\n\n1. first\n\n> said\n\n```\n<b>\n```")).toBe(
      '<ul><li>one</li><li><a href="https://a.co/?x=1&amp;y=2">two</a></li></ul>\n<ol><li>first</li></ol>\n<blockquote><p>said</p></blockquote>\n<pre><code>&lt;b&gt;</code></pre>',
    );
    expect(markdownHtml('[x](javascript:alert(1)) [y](https://a.co" onclick="z)')).not.toMatch(/href="javascript|onclick="z/);
  });
});

describe("Buffer", () => {
  let n = 0;
  const key = () => ({ apiKey: `k${++n}` });
  const channels = (list: object[]) => {
    reply({ data: { account: { organizations: [{ id: "org" }] } } });
    reply({ data: { channels: list.map((c) => ({ name: "ignita", isDisconnected: false, isLocked: false, ...c })) } });
  };
  const posted = () => reply({ data: { createPost: { post: { id: "post1" } } } });
  const clip = (over: object = {}): ActionPayload => ({ kind: "clip", hook: "h", caption: "c", shots: [], lengthSeconds: 20, videoUrl: "https://cdn.x/v.mp4", ...over }) as ActionPayload;

  it("posts to X right away", async () => {
    channels([{ id: "ch1", service: "twitter" }]);
    posted();
    const r = await bufferPublish(key(), "x", { kind: "post", text: "We are live" });
    expect(r?.note).toBe("Sent to ignita through Buffer.");
    expect(calls[2]!.body.variables.input).toEqual({ channelId: "ch1", text: "We are live", schedulingType: "automatic", mode: "shareNow" });
  });

  it("uploads the picture first and waits for it", async () => {
    channels([{ id: "ch1", service: "facebook", type: "page" }]);
    reply({ id: "as1", status: "processing" }, 202);
    reply({ data: { assets: { edges: [{ node: { id: "as1", status: "ready" } }] } } });
    posted();
    await bufferPublish(key(), "facebook", { kind: "post", text: "Look" }, "https://www.ignita.dev/i.jpg", { pollMs: 0 });
    expect(calls[2]!.body).toEqual({ url: "https://www.ignita.dev/i.jpg", metadata: { filename: "launch.jpg", organizationId: "org" } });
    expect(calls[4]!.body.variables.input).toMatchObject({ assets: [{ image: { id: "as1" } }], metadata: { facebook: { type: "post" } } });
  });

  it("keeps a TikTok as a draft unless the person chose Everyone", async () => {
    channels([{ id: "ch1", service: "tiktok" }]);
    reply({ id: "as1", status: "ready" });
    posted();
    const s = key();
    const r = await bufferPublish(s, "tiktok", clip({ tiktok: { privacy: "SELF_ONLY" } }));
    expect(calls[3]!.body.variables.input.saveToDraft).toBe(true);
    expect(r?.note).toMatch(/draft in Buffer/);
    reply({ id: "as2", status: "ready" });
    posted();
    await bufferPublish(s, "tiktok", clip({ tiktok: { privacy: "PUBLIC_TO_EVERYONE" } }));
    expect(calls[5]!.body.variables.input.saveToDraft).toBeUndefined();
  });

  it("falls back to posting by hand with no account or no video, and explains a lost link", async () => {
    channels([]);
    expect(await bufferPublish(key(), "x", { kind: "post", text: "Hi" })).toBeNull();
    expect(await bufferPublish(key(), "youtube", clip({ videoUrl: undefined }))).toBeNull();
    channels([{ id: "ch1", service: "linkedin", isDisconnected: true }]);
    await expect(bufferPublish(key(), "linkedin", { kind: "post", text: "Hi" })).rejects.toThrow(/lost its link/);
  });

  it("passes on Buffer's reason when it refuses a post", async () => {
    channels([{ id: "ch1", service: "threads" }]);
    reply({ data: { createPost: { message: "Queue is full." } } });
    await expect(bufferPublish(key(), "threads", { kind: "post", text: "Hi" })).rejects.toThrow("Buffer did not take the post. Queue is full.");
  });
});
