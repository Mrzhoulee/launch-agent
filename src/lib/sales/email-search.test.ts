import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { actions, launches, prospects, workspaces, type ProspectRow, type Workspace } from "../db/schema";
import { newId } from "../ids";
import { createWorkspace } from "../store";
import { addPerson, queueEmailSearch, runEmailSearch, runQueuedEmailSearches } from "./emails";

const NOW = new Date("2026-12-22T10:00:00Z");
const LATER = Date.now() + 60_000;
let db: Db;
let ws: Workspace;
let launchId: string;

const outreach = {
  firstName: "",
  fit: "strong" as const,
  fitReason: "They ship Thai goods abroad.",
  hook: "Ships Thai snacks to the US",
  whyNow: "Holiday orders",
  subject: "orders across borders",
  message: "Hi,\n\nSaw you ship Thai snacks to the US.\n\nWorth a look?\n\nOtto",
  followUp1: "One idea for holiday orders.",
  followUp2: "Should I close this out?",
};

/** Claude: web search calls answer with an email, writing calls with an email draft. */
function claude(email: string | Error, source = "https://thaishop.com/contact") {
  return vi.fn(async (opts: { webSearch?: unknown }) => {
    if (!opts.webSearch) return outreach;
    if (email instanceof Error) throw email;
    return { email, source };
  }) as never;
}
const pages = (html: string) => vi.fn(async (link: string) => ({ url: link, html }));
const read = async (link: string) => ({ url: link, title: "Thai Shop", description: "", text: "Thai snacks shipped worldwide." });

async function person(over: Partial<ProspectRow> = {}): Promise<ProspectRow> {
  const [p] = await db
    .insert(prospects)
    .values({
      id: newId("prs"),
      workspaceId: ws.id,
      launchId,
      name: "Thai Shop",
      email: "",
      link: "https://thaishop.com",
      channel: "other",
      notes: "Sells Thai snacks on eBay.",
      research: { fit: "strong", fitReason: "", hook: "", whyNow: "", source: "" },
      subject: "",
      message: "Hi, saw your shop. Worth a look?",
      followUps: ["", ""],
      stage: "draft",
      createdAt: NOW,
      updatedAt: NOW,
      ...over,
    })
    .returning();
  return p!;
}
const fresh = async (id: string) => (await db.select().from(prospects).where(eq(prospects.id, id)))[0]!;
const queued = async (id: string) => db.select().from(actions).where(and(eq(actions.prospectId, id), eq(actions.status, "pending")));

describe("email search", () => {
  beforeEach(async () => {
    db = await getDb();
    ws = await createWorkspace(db, { name: `Ignita ${newId("t")}`, timezone: "Asia/Bangkok" });
    launchId = newId("lch");
    await db.insert(launches).values({
      id: launchId,
      workspaceId: ws.id,
      name: "CONNEX",
      type: "growth",
      product: "Order management for cross border sellers",
      audience: "Thai sellers",
      goal: "10 customers",
      link: "https://connexglobal.co",
      launchDate: "2026-12-20",
      channels: ["x"],
      contacts: [],
      createdAt: NOW,
    });
  });

  it("queues every To send person without an email, and email people without a Queue item", async () => {
    const a = await person();
    const b = await person({ email: "dana@fylla.io", channel: "email", subject: "hi", message: "Hi Dana" });
    const c = await person({ email: "li@x.co", channel: "linkedin" });
    const d = await person({ stage: "sent" });
    const e = await person({ emailSearch: "none" });
    expect(await queueEmailSearch(db, ws.id, NOW)).toBe(2);
    expect((await fresh(a.id)).emailSearch).toBe("queued");
    expect((await fresh(b.id)).emailSearch).toBe("queued");
    for (const p of [c, d]) expect((await fresh(p.id)).emailSearch).toBeNull();
    expect((await fresh(e.id)).emailSearch).toBe("none");
  });

  it("saves the email, has Claude write an email and puts it in the Queue", async () => {
    const a = await person();
    await queueEmailSearch(db, ws.id, NOW);
    const html = "<p>" + "Thai snacks for every country. ".repeat(40) + "</p><p>owner@thaishop.com</p>";
    const r = await runEmailSearch(db, ws, { deadline: LATER, deps: { fetchHtml: pages(html), ask: claude("owner@thaishop.com"), read } });
    expect(r).toEqual({ found: 1, none: 0, failed: 0, left: 0 });
    const after = await fresh(a.id);
    expect(after).toMatchObject({ email: "owner@thaishop.com", channel: "email", subject: "orders across borders", emailSearch: "found" });
    expect(after.notes).toContain("Email found on https://thaishop.com");
    expect(await queued(a.id)).toHaveLength(1);
  });

  it("queues people who already have an email without asking Claude", async () => {
    const b = await person({ email: "dana@fylla.io", channel: "email", subject: "hi", message: "Hi Dana" });
    await queueEmailSearch(db, ws.id, NOW);
    const ask = claude("x@y.com");
    const r = await runEmailSearch(db, ws, { deadline: LATER, deps: { fetchHtml: pages(""), ask, read } });
    expect(r.found).toBe(1);
    expect(ask).not.toHaveBeenCalled();
    expect(await queued(b.id)).toHaveLength(1);
  });

  it("marks people with no public email", async () => {
    const a = await person();
    await queueEmailSearch(db, ws.id, NOW);
    const r = await runEmailSearch(db, ws, { deadline: LATER, deps: { fetchHtml: pages("<p>No contact here</p>"), ask: claude(""), read } });
    expect(r).toEqual({ found: 0, none: 1, failed: 0, left: 0 });
    expect((await fresh(a.id)).emailSearch).toBe("none");
    expect(await queued(a.id)).toHaveLength(0);
  });

  it("puts a failed person back in the queue and keeps any email it found", async () => {
    const a = await person();
    await queueEmailSearch(db, ws.id, NOW);
    const failing = vi.fn(async (opts: { webSearch?: unknown }) => {
      if (opts.webSearch) return { email: "owner@thaishop.com", source: "https://www.facebook.com/thaishop" };
      throw new Error("Claude is busy");
    }) as never;
    const first = await runEmailSearch(db, ws, { deadline: LATER, deps: { fetchHtml: pages(""), ask: failing, read } });
    expect(first).toEqual({ found: 0, none: 0, failed: 1, left: 1 });
    expect(await fresh(a.id)).toMatchObject({ email: "owner@thaishop.com", emailSearch: "queued" });

    const ask = claude("never@used.com");
    const second = await runEmailSearch(db, ws, { deadline: LATER, deps: { fetchHtml: pages(""), ask, read } });
    expect(second.found).toBe(1);
    expect((ask as unknown as { mock: { calls: Array<[{ webSearch?: unknown }]> } }).mock.calls.every(([o]) => !o.webSearch)).toBe(true);
    expect(await queued(a.id)).toHaveLength(1);
  });

  it("leaves people another run is working on, and picks up stale work", async () => {
    const busy = await person({ emailSearch: "working", emailSearchAt: new Date() });
    const stale = await person({ email: "a@stale.co", channel: "email", subject: "hi", message: "Hi", emailSearch: "working", emailSearchAt: new Date(Date.now() - 20 * 60_000) });
    const r = await runEmailSearch(db, ws, { deadline: LATER, deps: { fetchHtml: pages(""), ask: claude(""), read } });
    expect(r.found).toBe(1);
    expect((await fresh(busy.id)).emailSearch).toBe("working");
    expect((await fresh(stale.id)).emailSearch).toBe("found");
  });

  it("starts no new person after the deadline", async () => {
    await person();
    await person();
    await queueEmailSearch(db, ws.id, NOW);
    const r = await runEmailSearch(db, ws, { deadline: Date.now() - 1, deps: { fetchHtml: pages(""), ask: claude(""), read } });
    expect(r).toEqual({ found: 0, none: 0, failed: 0, left: 2 });
  });

  it("lets the scheduler finish queued searches, skipping paused workspaces", async () => {
    const b = await person({ email: "dana@fylla.io", channel: "email", subject: "hi", message: "Hi Dana" });
    await queueEmailSearch(db, ws.id, NOW);
    await runQueuedEmailSearches(db, LATER);
    expect((await fresh(b.id)).emailSearch).toBe("found");

    const c = await person({ email: "li@fylla.io", channel: "email", subject: "hi", message: "Hi Li" });
    await queueEmailSearch(db, ws.id, NOW);
    await db.update(workspaces).set({ paused: true }).where(eq(workspaces.id, ws.id));
    await runQueuedEmailSearches(db, LATER);
    expect((await fresh(c.id)).emailSearch).toBe("queued");
  });

  it("adds someone in one step: finds the email on their page, writes the email and queues it", async () => {
    const ask = claude("never@used.com");
    const page = pages(`<p>Thai desserts.</p><a href="mailto:admin@ignita.dev">Email us</a>`);
    const r = await addPerson(db, ws, { launchId, name: "", email: "", link: "ignita.dev/demo/kanom-kiln", notes: "" }, { fetchHtml: page, ask, read });
    expect(r.prospect).toMatchObject({ email: "admin@ignita.dev", channel: "email", emailSearch: "found", subject: "orders across borders" });
    expect(r.queued).toBe(true);
    expect(await queued(r.prospect.id)).toHaveLength(1);
    expect((ask as unknown as { mock: { calls: Array<[{ webSearch?: unknown }]> } }).mock.calls.some(([o]) => o.webSearch)).toBe(false);
  });

  it("adds someone with no public email as a DM on the site they use", async () => {
    const r = await addPerson(db, ws, { launchId, name: "Dana", email: "", link: "https://x.com/dana", notes: "Posted that her launch got no signups this week." }, { fetchHtml: pages(""), ask: claude(""), read });
    expect(r.prospect).toMatchObject({ channel: "x", email: "", emailSearch: "none" });
    expect(r.queued).toBe(false);
    expect(await queued(r.prospect.id)).toHaveLength(0);
  });

  it("uses the email it is given without searching", async () => {
    const fetchHtml = pages("");
    const r = await addPerson(db, ws, { launchId, name: "Li", email: "li@fylla.io", link: "fylla.io", notes: "" }, { fetchHtml, ask: claude("x@y.com"), read });
    expect(r.prospect).toMatchObject({ channel: "email", email: "li@fylla.io", emailSearch: "found" });
    expect(fetchHtml).not.toHaveBeenCalled();
    expect(await queued(r.prospect.id)).toHaveLength(1);
  });
});
