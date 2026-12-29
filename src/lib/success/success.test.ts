import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { actions, launches, links, prospects, tasks, type ProspectRow, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { isPerson } from "../links";
import { salesStats } from "../sales";
import { createWorkspace } from "../store";
import type { ActionPayload, ActionResult, IntegrationId } from "../types";
import { successNumbers, writtenTo } from ".";
import { adviceFor, successForChat } from "./advice";
import { chanceOfGap, clearlyBetter, rate } from "./compare";
import { outreachNumbers, postNumbers, type Contacted, type SentPost } from "./numbers";
import { latestReview, reviewable, reviewBlocked, reviewMessages, SuccessError, withoutName } from "./review";

const NOW = new Date("2026-12-29T09:00:00Z");
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);

const person = (over: Partial<Contacted> = {}): Contacted => ({
  channel: "email",
  kind: "buyer",
  fit: "some",
  chance: "medium",
  product: "Fylla",
  sentAt: daysAgo(10),
  replied: false,
  followUpsSent: 0,
  customer: false,
  ...over,
});
/** That many people, the first few of whom answered. */
const people = (written: number, replied: number, over: Partial<Contacted> = {}) => Array.from({ length: written }, (_, i) => person({ replied: i < replied, ...over }));
const post = (tool: IntegrationId, clicks: number | null): SentPost => ({ tool, title: `${tool} post`, url: null, sentAt: daysAgo(5), clicks });
const numbers = (who: Contacted[], posts: SentPost[] = []) => ({ outreach: outreachNumbers(who, NOW), posts: postNumbers(posts) });
const ids = (who: Contacted[], posts: SentPost[] = [], due = 0) => adviceFor(numbers(who, posts), due).map((a) => a.id);

describe("telling a difference from luck", () => {
  it("shows no percentage until ten people were written to", () => {
    expect(rate({ hits: 1, of: 9 })).toBeNull();
    expect(rate({ hits: 1, of: 10 })).toBe(10);
    expect(rate({ hits: 0, of: 0 })).toBeNull();
  });

  it("works out the chance of a gap the way Fisher's exact test does", () => {
    // The lady tasting tea: all four right out of eight cups is 1 in 70.
    expect(chanceOfGap({ hits: 4, of: 4 }, { hits: 0, of: 4 })).toBeCloseTo(1 / 70, 6);
    expect(chanceOfGap({ hits: 3, of: 4 }, { hits: 1, of: 4 })).toBeCloseTo(17 / 70, 6);
    expect(chanceOfGap({ hits: 0, of: 10 }, { hits: 0, of: 10 })).toBeCloseTo(1, 6);
  });

  it("only calls one group better when the gap is big enough for the number of people", () => {
    expect(clearlyBetter({ hits: 2, of: 10 }, { hits: 1, of: 10 })).toBe(false);
    expect(clearlyBetter({ hits: 8, of: 20 }, { hits: 1, of: 20 })).toBe(true);
    expect(clearlyBetter({ hits: 1, of: 20 }, { hits: 8, of: 20 })).toBe(false);
    expect(clearlyBetter({ hits: 5, of: 5 }, { hits: 0, of: 20 })).toBe(false);
  });
});

describe("counting outreach and posts", () => {
  it("splits people by channel, and keeps those who may still answer apart", () => {
    const { outreach } = numbers([...people(12, 3), ...people(4, 1, { channel: "x", sentAt: daysAgo(1) }), person({ customer: true, replied: true, followUpsSent: 1 })]);
    expect(outreach.all).toMatchObject({ written: 17, replied: 5, rate: 29, settled: { hits: 4, of: 13 } });
    expect(outreach.mayStillAnswer).toBe(3);
    expect(outreach.customers).toBe(1);
    expect(outreach.channels.map((g) => [g.label, g.replied, g.written, g.rate])).toEqual([
      ["Email", 4, 13, 31],
      ["X DM", 1, 4, null],
    ]);
    expect(outreach.repliedAfter).toEqual({ first: 4, followUp: 1 });
  });

  it("counts clicks only for posts with a link, best tool first", () => {
    const { posts } = numbers([], [post("x", 4), post("x", 1), post("x", null), post("linkedin", 9), post("slack", null)]);
    expect(posts).toMatchObject({ sent: 5, tracked: 3, clicks: 14 });
    expect(posts.tools).toEqual([
      { tool: "linkedin", sent: 1, tracked: 1, clicks: 9, perPost: 9 },
      { tool: "x", sent: 3, tracked: 2, clicks: 5, perPost: 2.5 },
      { tool: "slack", sent: 1, tracked: 0, clicks: 0, perPost: null },
    ]);
    expect(posts.best.map((p) => p.clicks)).toEqual([9, 4, 1]);
  });
});

describe("what to change", () => {
  it("says nothing about channels when the gap could be luck", () => {
    expect(ids([...people(12, 2), ...people(12, 1, { channel: "x" })])).toEqual([]);
  });

  it("names the channel that clearly gets more replies, with its counts", () => {
    const advice = adviceFor(numbers([...people(20, 8, { channel: "x" }), ...people(20, 1)]), 0);
    expect(advice).toHaveLength(1);
    expect(advice[0]).toMatchObject({ id: "channel", title: "Write more by X DM, less by Email", why: "8 of 20 answered by X DM. 1 of 20 did by Email." });
  });

  it("does not blame a channel whose people were only just written to", () => {
    expect(ids([...people(20, 8, { channel: "x" }), ...people(20, 0, { sentAt: daysAgo(1) })])).toEqual([]);
  });

  it("only trusts the message score when better scores did get more replies", () => {
    expect(ids([...people(20, 9, { chance: "high" }), ...people(20, 1, { chance: "low" })])).toEqual(["chance"]);
    expect(ids([...people(20, 1, { chance: "high" }), ...people(20, 9, { chance: "low" })])).toEqual([]);
  });

  it("asks for a change when nobody answers, and for more people when there are too few", () => {
    expect(ids(people(15, 0))).toEqual(["no_replies"]);
    expect(ids(people(15, 0, { sentAt: daysAgo(1) }))).toEqual([]);
    expect(ids(people(4, 1))).toEqual(["more_people"]);
    expect(adviceFor(numbers(people(9, 1)), 0)[0]?.title).toBe("Write to 1 more person");
  });

  it("puts follow ups that are due first", () => {
    const advice = adviceFor(numbers(people(12, 3, { followUpsSent: 1 })), 2);
    expect(advice[0]).toMatchObject({ id: "follow_ups", title: "Send the 2 follow ups that are due", why: "3 of your 3 replies came after a follow up, not the first message." });
  });

  it("compares tools once each has three posts and there are enough clicks", () => {
    const enough = people(12, 2);
    expect(ids(enough, [post("x", 12), post("x", 10), post("x", 9), post("linkedin", 1), post("linkedin", 0), post("linkedin", 2)])).toEqual(["tool"]);
    expect(ids(enough, [post("x", 12), post("x", 10), post("linkedin", 1), post("linkedin", 0), post("linkedin", 2)])).toEqual([]);
    expect(ids(enough, [post("x", 2), post("x", 2), post("x", 2), post("linkedin", 0), post("linkedin", 0), post("linkedin", 1)])).toEqual([]);
    expect(ids(enough, [post("x", null), post("x", null), post("x", 3)])).toEqual(["no_link"]);
  });

  it("gives Ask Claude the same numbers, with null where there are too few people", () => {
    const chat = successForChat(numbers(people(4, 1), [post("x", 3)]), 0);
    expect(chat.outreach).toMatchObject({ written_to: 4, replied: 1, reply_rate_percent: null });
    expect(chat.posts.by_tool).toEqual([{ tool: "X", sent: 1, with_a_link: 1, clicks: 3, clicks_per_post: 3 }]);
    expect(chat.advice[0]).toContain("Write to 6 more people");
  });
});

describe("clicks", () => {
  it("count people, not the apps that open a link to preview it", () => {
    for (const person of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 14; CUBOT KINGKONG STAR) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/540.0]",
    ]) {
      expect(isPerson(person), person).toBe(true);
    }
    for (const bot of [
      null,
      "",
      "Twitterbot/1.0",
      "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "WhatsApp/2.23.20.0",
      "TelegramBot (like TwitterBot)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ]) {
      expect(isPerson(bot), String(bot)).toBe(false);
    }
  });
});

describe("a workspace's own numbers", () => {
  let db: Db;
  let ws: Workspace;
  let launchId: string;

  async function wrote(over: Partial<ProspectRow> = {}, where = { ws, launchId }) {
    const row: ProspectRow = {
      id: newId("prs"),
      workspaceId: where.ws.id,
      launchId: where.launchId,
      name: "Dana Lee",
      email: "dana@example.com",
      link: "",
      channel: "email",
      kind: "buyer",
      followers: null,
      notes: "",
      research: { fit: "strong", fitReason: "", hook: "launching next Tuesday", whyNow: "", source: "" },
      fromPitch: false,
      subject: "your launch",
      message: "Hi Dana,\n\nYou are launching next Tuesday. Who answers the comments while you sleep?",
      followUps: [],
      stage: "sent",
      sentAt: daysAgo(6),
      lastSentAt: daysAgo(6),
      followUpsSent: 0,
      nextFollowUpAt: null,
      gmailThreadId: null,
      gmailMessageId: null,
      repliedAt: null,
      emailSearch: null,
      emailSearchAt: null,
      createdAt: daysAgo(7),
      updatedAt: daysAgo(6),
      ...over,
    };
    await db.insert(prospects).values(row);
    return row;
  }

  async function posted(tool: IntegrationId, over: { clicks?: number; keepsLink?: boolean; result?: ActionResult; kind?: "post" | "event"; status?: "executed" | "pending"; prospectId?: string } = {}) {
    const taskId = newId("tsk");
    const actionId = newId("act");
    const code = newId("c").replace(/[^A-Za-z0-9]/g, "").slice(-8);
    const kind = over.kind ?? "post";
    await db.insert(tasks).values({ id: taskId, launchId, offsetDays: 0, dueDate: "2026-12-20", dueTime: "09:00", channel: tool, kind, title: `${tool} launch post`, brief: "", createdAt: daysAgo(9) });
    await db.insert(actions).values({
      id: actionId,
      workspaceId: ws.id,
      launchId,
      taskId,
      prospectId: over.prospectId,
      integrationId: tool,
      kind,
      payload: { text: over.keepsLink === false ? "We are live" : `We are live https://www.ignita.dev/r/${code}` } as unknown as ActionPayload,
      status: over.status ?? "executed",
      scheduledFor: daysAgo(5),
      result: over.result ?? null,
      createdAt: daysAgo(6),
      executedAt: over.status === "pending" ? null : daysAgo(5),
    });
    if (over.clicks !== undefined) await db.insert(links).values({ code, workspaceId: ws.id, launchId, actionId, channel: tool, url: "https://example.com", clicks: over.clicks, createdAt: daysAgo(6) });
  }

  async function workspace(name: string) {
    const made = await createWorkspace(db, { name, timezone: "UTC" });
    const id = newId("lch");
    await db.insert(launches).values({
      id,
      workspaceId: made.id,
      name: "Fylla",
      type: "growth",
      product: "Forms that fill themselves",
      audience: "Accountants",
      goal: "10 customers",
      link: "https://fylla.example",
      launchDate: "2026-12-20",
      channels: ["x"],
      contacts: [],
      createdAt: daysAgo(9),
    });
    return { ws: made, launchId: id };
  }

  beforeAll(async () => {
    db = await getDb();
    ({ ws, launchId } = await workspace("Acme"));
  });

  it("start empty", async () => {
    const empty = await successNumbers(db, ws.id, NOW);
    expect(empty.outreach.all).toMatchObject({ written: 0, replied: 0, rate: null });
    expect(empty.posts).toEqual({ sent: 0, tracked: 0, clicks: 0, tools: [], best: [] });
  });

  it("count the same people Sales does, and nobody from another workspace", async () => {
    await wrote({ stage: "replied", repliedAt: daysAgo(4) });
    await wrote({ stage: "won", repliedAt: null, followUpsSent: 1 });
    // Answered first, then said no: that is still a reply.
    await wrote({ stage: "lost", repliedAt: daysAgo(3), channel: "x" });
    await wrote({ stage: "lost", channel: "x" });
    await wrote();
    await wrote({ stage: "draft", sentAt: null });
    const other = await workspace("Someone else");
    await wrote({ stage: "won" }, other);

    const { outreach } = await successNumbers(db, ws.id, NOW);
    const sales = await salesStats(db, ws.id, NOW);
    expect(outreach.all).toMatchObject({ written: 5, replied: 3 });
    expect([outreach.all.written, outreach.all.replied]).toEqual([sales.contacted, sales.replied]);
    expect(outreach.customers).toBe(1);
    expect(outreach.products.map((g) => g.label)).toEqual(["Fylla"]);
  });

  it("count clicks on posts that went out with their link, and leave the rest out", async () => {
    await posted("x", { clicks: 7 });
    await posted("x", { clicks: 0, keepsLink: false });
    await posted("linkedin", { clicks: 2, result: { url: "https://example.com/post" } as ActionResult });
    await posted("linkedin", { clicks: 50, result: { simulated: true } as ActionResult });
    await posted("google_calendar", { kind: "event" });
    await posted("x", { clicks: 9, status: "pending" });
    const sale = await wrote();
    await posted("gmail", { clicks: 30, prospectId: sale.id });

    const { posts } = await successNumbers(db, ws.id, NOW);
    expect(posts).toMatchObject({ sent: 3, tracked: 2, clicks: 9 });
    expect(posts.tools.map((t) => [t.tool, t.sent, t.tracked, t.clicks])).toEqual([
      ["x", 2, 1, 7],
      ["linkedin", 1, 1, 2],
    ]);
    expect(posts.best[1]?.url).toBe("https://example.com/post");
  });

  it("only review messages once there is enough to compare, before spending a Claude action", async () => {
    expect(reviewBlocked({ answered: 1, ignored: 9 })).toBe("Claude needs at least 3 replies to compare. You have 1.");
    expect(reviewBlocked({ answered: 3, ignored: 2 })).toBe("Claude needs at least 5 messages that got no answer after 3 days to compare. You have 2.");
    expect(reviewBlocked({ answered: 3, ignored: 5 })).toBeNull();
    let asked = 0;
    const ask = (async () => void asked++) as never;
    await expect(reviewMessages(db, ws, { ask, now: NOW })).rejects.toThrow(SuccessError);
    expect(asked).toBe(0);
    expect(await latestReview(db, ws.id)).toBeNull();
  });

  it("give Claude the words without the names, and keep what it says", async () => {
    await wrote({ sentAt: daysAgo(4) });
    await wrote({ sentAt: daysAgo(4) });
    // Written to yesterday, so this one is not ignored yet.
    await wrote({ sentAt: daysAgo(1), message: "Hi Dana,\n\nToo fresh to count." });
    const seen: { prompt: string; feature: string }[] = [];
    const ask = (async (opts: { prompt: string; feature: string }) => {
      seen.push(opts);
      return { summary: " The answered ones ask one short question. ", answered: ["They end with a question.", ""], ignored: [], changes: ["Ask one thing.", "Cut the link.", "Name the date.", "A fourth."] };
    }) as never;
    const row = await reviewMessages(db, ws, { ask, now: NOW });

    expect(seen).toHaveLength(1);
    expect(seen[0]!.feature).toBe("success");
    expect(seen[0]!.prompt).toContain("Hi [name],");
    expect(seen[0]!.prompt).not.toMatch(/dana/i);
    expect(seen[0]!.prompt).not.toContain("Too fresh to count");
    expect(row.result).toEqual({
      summary: "The answered ones ask one short question.",
      answered: ["They end with a question."],
      ignored: [],
      changes: ["Ask one thing.", "Cut the link.", "Name the date."],
      read: { answered: 3, ignored: 5 },
      written: 9,
      replied: 3,
    });
    expect((await latestReview(db, ws.id))?.id).toBe(row.id);

    const { answered, ignored } = reviewable(await writtenTo(db, ws.id), NOW);
    const { outreach } = await successNumbers(db, ws.id, NOW);
    // The page works this out from the numbers it already has, so both have to agree.
    expect([answered.length, ignored.length]).toEqual([outreach.all.replied, outreach.all.written - outreach.all.replied - outreach.mayStillAnswer]);
  });
});

describe("taking a name out of a message", () => {
  const dana = { name: "Dana Lee", email: "dana@example.com" };

  it("removes the full name, the address and the greeting", () => {
    expect(withoutName("Hi Dana,\n\nI saw Dana Lee on X. Is dana@example.com right?", dana)).toBe("Hi [name],\n\nI saw [name] on X. Is [name] right?");
    expect(withoutName("Dana, quick one", dana)).toBe("[name], quick one");
  });

  it("takes a one word name out everywhere, but not the first word of a longer one", () => {
    expect(withoutName("Hey Rose,\n\nYour sales rose last month.", { name: "Rose", email: "" })).toBe("Hey [name],\n\nYour sales [name] last month.");
    expect(withoutName("The shop is live", { name: "The Kiln", email: "" })).toBe("The shop is live");
    expect(withoutName("Hi there", { name: "", email: "" })).toBe("Hi there");
  });
});
