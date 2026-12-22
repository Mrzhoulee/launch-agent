import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { contacts, inboxMessages, launches, prospects, workspaces, type Workspace } from "../db/schema";
import { newId } from "../ids";
import type { Page } from "../page-reader";
import { createWorkspace, getWorkspaceById } from "../store";
import {
  createProspect,
  deleteProspect,
  DAILY_EMAIL_CAP,
  followUpDue,
  getProspect,
  markFollowUpSent,
  markSent,
  polishProspect,
  saveDraft,
  savePitch,
  salesStats,
  SalesError,
  sendFirstEmail,
  setStage,
  strengthenProspect,
  walledHost,
  brandFromTitle,
  syncProspectReplies,
  type NewProspect,
} from ".";

const NOW = new Date("2026-12-14T09:00:00Z");
const DAY = 86_400_000;

const written = {
  firstName: "Dana",
  fit: "strong" as const,
  fitReason: "They launch next week and will need posts and replies.",
  hook: "Launching on Product Hunt next Tuesday",
  whyNow: "Launch is days away",
  subject: "your launch next week",
  message: "Hi Dana,\n\nSaw Fylla launches on Product Hunt next Tuesday.\n\nWorth a look?\n\n[Your name]",
  followUp1: "One idea for launch day: answer every comment in the first hour.",
  followUp2: "Should I close this out?",
};

let db: Db;
let ws: Workspace;
let launchId: string;
const prompts: string[] = [];
const reads: string[] = [];

const deps = {
  now: NOW,
  ask: (async (opts: { prompt: string }) => {
    prompts.push(opts.prompt);
    return written;
  }) as never,
  read: async (link: string): Promise<Page> => {
    reads.push(link);
    return { url: link, title: "Fylla", description: "Forms that fill themselves", text: "Fylla turns any PDF into a smart form." };
  },
};

const base: NewProspect = { launchId: "", name: "Dana Lee", email: "dana@fylla.io", link: "fylla.io", channel: "email", notes: "Launching on Product Hunt next Tuesday" };

async function add(over: Partial<NewProspect> = {}) {
  return createProspect(db, ws, { ...base, launchId, ...over }, deps);
}

describe("sales", () => {
  it("names a business after its page title when no name is given", async () => {
    const p = await createProspect(
      db,
      ws,
      { ...base, launchId, name: "", email: "", channel: "other", link: "https://ignita.dev/demo/kanom-kiln" },
      {
        ...deps,
        ask: (async () => ({ ...written, firstName: "" })) as never,
        read: async (link: string): Promise<Page> => ({ url: link, title: "Kanom Kiln, Thai desserts baked in Bangkok (demo brand) | Ignita", description: "", text: "Thai desserts." }),
      },
    );
    expect(p.name).toBe("Kanom Kiln");
    await deleteProspect(db, ws.id, p.id);
    expect(brandFromTitle("Home | Siam Silk")).toBe("Siam Silk");
    expect(brandFromTitle("")).toBe("");
  });

  beforeAll(async () => {
    db = await getDb();
    ws = await createWorkspace(db, { name: "Ignita", timezone: "UTC" });
    launchId = newId("lch");
    await db.insert(launches).values({
      id: launchId,
      workspaceId: ws.id,
      name: "Ignita",
      type: "growth",
      product: "Claude drafts your posts, outreach and replies, and you approve them",
      audience: "B2B SaaS founders",
      goal: "10 customers",
      link: "https://www.ignita.dev",
      launchDate: "2026-12-14",
      channels: ["gmail"],
      contacts: [],
      createdAt: NOW,
    });
  });

  it("reads their page, writes a first message about them and saves it as a draft", async () => {
    const p = await add();
    expect(reads).toEqual(["https://fylla.io/"]);
    expect(prompts.at(-1)).toContain("Fylla turns any PDF into a smart form.");
    expect(p).toMatchObject({ stage: "draft", email: "dana@fylla.io", subject: "your launch next week", channel: "email" });
    expect(p.research).toMatchObject({ fit: "strong", hook: "Launching on Product Hunt next Tuesday", source: "their page and your notes" });
    expect(p.followUps).toHaveLength(2);
  });

  it("refuses what would make a bad message or a bad send", async () => {
    await expect(add({ email: "", channel: "email" })).rejects.toThrow(/email address/);
    await expect(add({ email: "not-an-email" })).rejects.toThrow(/does not look right/);
    await expect(add({ email: "", channel: "x", link: "", notes: "nice" })).rejects.toThrow(/Paste their link/);
    await expect(add({ email: "", channel: "x", link: "https://x.com/dana", notes: "" })).rejects.toThrow(/Paste their bio/);
    await expect(add()).rejects.toThrow(/already in Sales/);
    await db.insert(contacts).values({ id: newId("con"), workspaceId: ws.id, name: "No", email: "no@corp.com", doNotContact: true, createdAt: NOW });
    await expect(add({ email: "no@corp.com" })).rejects.toThrow(/do not contact/);
  });

  it("works from the notes when the page needs a login, without fetching it", async () => {
    const before = reads.length;
    const p = await add({ email: "", channel: "x", name: "Sam", link: "https://x.com/sam", notes: "Posted that their team wastes hours on launch posts every week" });
    expect(reads.length).toBe(before);
    expect(prompts.at(-1)).toContain("need a login");
    expect(p.research.source).toBe("your notes");
    expect(p.subject).toBe("");
  });

  it("treats Shopee and Lazada shops as pages it cannot read, on any country site", () => {
    expect(walledHost("https://shopee.co.th/someshop")).toBe("shopee.co.th");
    expect(walledHost("https://www.lazada.co.th/karn-shop")).toBe("lazada.co.th");
    expect(walledHost("https://shopee.sg/shop/123")).toBe("shopee.sg");
    expect(walledHost("https://www.lazada.com.my/x")).toBe("lazada.com.my");
    expect(walledHost("https://shopeefans.com/x")).toBeNull();
  });

  it("asks for notes on a Shopee shop, then writes from them without fetching the page", async () => {
    await expect(add({ email: "", channel: "other", link: "https://shopee.co.th/honeyshop", notes: "" })).rejects.toThrow(/only load in a browser/);
    const before = reads.length;
    const p = await add({ email: "", channel: "other", name: "Honey shop", link: "https://shopee.co.th/honeyshop", notes: "Sells Thai wild honey on Shopee, about 2,000 sales so far" });
    expect(reads.length).toBe(before);
    expect(prompts.at(-1)).toContain("only load in a browser");
    expect(p.research.source).toBe("your notes");
    await deleteProspect(db, ws.id, p.id);
  });

  it("runs two follow ups at 3 and 7 days, then stops", async () => {
    const p = await add({ email: "mia@acme.com", name: "Mia" });
    await markSent(db, p, NOW);
    let row = await getProspect(db, ws.id, p.id);
    expect(row.stage).toBe("sent");
    expect(row.nextFollowUpAt?.getTime()).toBe(NOW.getTime() + 3 * DAY);
    expect(followUpDue(row, new Date(NOW.getTime() + 2 * DAY))).toBe(false);
    expect(followUpDue(row, new Date(NOW.getTime() + 3 * DAY))).toBe(true);

    const day3 = new Date(NOW.getTime() + 3 * DAY);
    await markFollowUpSent(db, row, "A new idea for you", day3);
    row = await getProspect(db, ws.id, p.id);
    expect(row.followUpsSent).toBe(1);
    expect(row.followUps[0]).toBe("A new idea for you");
    expect(row.nextFollowUpAt?.getTime()).toBe(Math.max(NOW.getTime() + 7 * DAY, day3.getTime() + 3 * DAY));

    await markFollowUpSent(db, row, "", new Date(NOW.getTime() + 7 * DAY));
    row = await getProspect(db, ws.id, p.id);
    expect(row.followUpsSent).toBe(2);
    expect(row.nextFollowUpAt).toBeNull();
    expect(followUpDue(row, new Date(NOW.getTime() + 30 * DAY))).toBe(false);
    await expect(markFollowUpSent(db, row, "again", NOW)).rejects.toThrow(SalesError);
  });

  it("marks them replied when their email reaches the Inbox after the first message", async () => {
    const p = await add({ email: "lee@beta.io", name: "Lee" });
    await markSent(db, p, NOW);
    const msg = (at: Date) => ({
      id: newId("inb"),
      workspaceId: ws.id,
      source: "gmail" as const,
      externalId: newId("ext"),
      fromAddress: "lee@beta.io",
      body: "Sounds interesting, tell me more",
      receivedAt: at,
      meta: { kind: "gmail" as const, threadId: "t", messageId: "m", references: "", subject: "Re: hi" },
      createdAt: at,
    });
    await db.insert(inboxMessages).values(msg(new Date(NOW.getTime() - DAY)));
    expect(await syncProspectReplies(db, ws.id, NOW)).toBe(0);
    await db.insert(inboxMessages).values(msg(new Date(NOW.getTime() + DAY)));
    expect(await syncProspectReplies(db, ws.id, NOW)).toBe(1);
    const row = await getProspect(db, ws.id, p.id);
    expect(row.stage).toBe("replied");
    expect(row.nextFollowUpAt).toBeNull();
    expect(row.repliedAt?.getTime()).toBe(NOW.getTime() + DAY);
  });

  it("moves conversations forward only after the first message went out", async () => {
    const p = await add({ email: "kim@gamma.io", name: "Kim" });
    await expect(setStage(db, p, "call", NOW)).rejects.toThrow(/Send the first message/);
    await markSent(db, p, NOW);
    await setStage(db, await getProspect(db, ws.id, p.id), "call", NOW);
    let row = await getProspect(db, ws.id, p.id);
    expect(row.stage).toBe("call");
    expect(row.repliedAt).not.toBeNull();
    await setStage(db, row, "lost", NOW);
    await setStage(db, await getProspect(db, ws.id, p.id), "reopen", NOW);
    row = await getProspect(db, ws.id, p.id);
    expect(row.stage).toBe("sent");
  });

  it("counts drafts, people contacted, replies, calls and the reply rate", async () => {
    const s = await salesStats(db, ws.id, NOW);
    // Mia, Lee and Kim were contacted. Lee replied, and Kim did before the call fell through.
    expect(s.contacted).toBe(3);
    expect(s.replied).toBe(2);
    expect(s.calls).toBe(0);
    expect(s.drafts).toBe(2);
    expect(s.replyRate).toBe(67);
  });

  it("will not send with a blank to fill, without Gmail, while paused, or past the daily cap", async () => {
    const p = await add({ email: "ola@delta.io", name: "Ola" });
    await expect(sendFirstEmail(db, ws, p, NOW)).rejects.toThrow(/Replace \[Your name\]/);
    await saveDraft(db, p, { subject: p.subject, message: p.message.replace("[Your name]", "Otto"), followUps: p.followUps }, NOW);
    const ready = await getProspect(db, ws.id, p.id);
    await expect(sendFirstEmail(db, ws, ready, NOW)).rejects.toThrow(/Connect Gmail/);

    await db.update(workspaces).set({ paused: true }).where(eq(workspaces.id, ws.id));
    const paused = (await getWorkspaceById(db, ws.id))!;
    await expect(sendFirstEmail(db, paused, ready, NOW)).rejects.toThrow(/paused/);
    await db.update(workspaces).set({ paused: false }).where(eq(workspaces.id, ws.id));

    for (let i = 0; i < DAILY_EMAIL_CAP; i++) {
      await db.insert(prospects).values({
        id: newId("pro"),
        workspaceId: ws.id,
        email: `bulk${i}@example.com`,
        research: { fit: "some", fitReason: "", hook: "", whyNow: "", source: "your notes" },
        stage: "sent",
        sentAt: NOW,
        lastSentAt: new Date(NOW.getTime() - 60_000),
        gmailThreadId: `t${i}`,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }
    await expect(sendFirstEmail(db, ws, ready, NOW)).rejects.toThrow(/at most 20 sales emails a day/);
  });
  it("uses the founder's own pitch word for word and only fills the line about them", async () => {
    await expect(savePitch(db, ws.id, launchId, "no spot here")).rejects.toThrow(/\[about them\]/);
    await savePitch(db, ws.id, launchId, "hey [Name], [About them]. I built Ignita. want a look?");
    const pitchAsk = (async () => ({ ...written, aboutThem: "saw Zed ships a new editor this week." })) as never;
    const p = await createProspect(db, ws, { ...base, launchId, email: "nate@zed.dev", name: "Nate Butler", notes: "Ships a new editor this week" }, { ...deps, ask: pitchAsk });
    expect(p.fromPitch).toBe(true);
    expect(p.message).toBe("hey Nate, saw Zed ships a new editor this week. I built Ignita. want a look?");
    await expect(strengthenProspect(db, ws, p, { subject: p.subject, message: p.message }, deps)).rejects.toThrow(/your own pitch/);

    const fixed = "hey Nate, saw Zed ships a new editor this week. I built Ignita. want a look?";
    const polishAsk = (async () => ({ text: fixed })) as never;
    const changed = await polishProspect(db, ws, p, { subject: p.subject, message: "hey Nate,  saw Zed ships a new editor this week.I built Ignita. want a look?" }, { ask: polishAsk, now: NOW });
    expect(changed).toBe(true);
    expect((await getProspect(db, ws.id, p.id)).message).toBe(fixed);
    await savePitch(db, ws.id, launchId, "");
  });
});
