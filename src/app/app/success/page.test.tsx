import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => current.session }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { signUp } from "@/lib/accounts";
import { getDb, type Db } from "@/lib/db";
import { launches, prospects, successReviews, type Workspace } from "@/lib/db/schema";
import { newId } from "@/lib/ids";
import SuccessPage from "./page";

const DAY = 86_400_000;
let db: Db;
let workspace: Workspace;

const page = async () =>
  renderToStaticMarkup(await SuccessPage())
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

async function wrote(count: number, replied: number, channel: "email" | "x") {
  const sentAt = new Date(Date.now() - 6 * DAY);
  for (let i = 0; i < count; i++) {
    await db.insert(prospects).values({
      id: newId("prs"),
      workspaceId: workspace.id,
      launchId: "lch_page",
      name: `Person ${channel} ${i}`,
      channel,
      research: { fit: "some", fitReason: "", hook: "", whyNow: "", source: "" },
      message: "Who answers the comments while you sleep?",
      stage: i < replied ? "replied" : "sent",
      sentAt,
      repliedAt: i < replied ? sentAt : null,
      createdAt: sentAt,
      updatedAt: sentAt,
    });
  }
}

beforeAll(async () => {
  db = await getDb();
  const made = await signUp(db, { name: "Mia", email: "mia.success@example.com", company: "Acme", password: "a long password", timezone: "UTC" });
  workspace = made.workspace;
  current.session = { db, ...made, role: "owner" };
});

describe("the success rate page", () => {
  it("says what is missing instead of showing a rate of zero", async () => {
    const text = await page();
    expect(text).toContain("Written to 0");
    expect(text).toContain("Reply rate Too few yet");
    expect(text).toContain("Nobody has been written to from Sales yet");
    expect(text).toContain("Claude needs at least 3 replies to compare. You have 0.");
    expect(text).not.toMatch(/\d%|NaN|undefined|null/);
  });

  it("shows each channel's own count and what to change", async () => {
    await db.insert(launches).values({ id: "lch_page", workspaceId: workspace.id, name: "Fylla", type: "growth", product: "Forms", audience: "Accountants", goal: "10", link: "https://example.com", launchDate: "2026-12-20", channels: ["x"], contacts: [], createdAt: new Date() });
    await wrote(20, 8, "x");
    await wrote(20, 1, "email");
    const text = await page();
    expect(text).toContain("Written to 40 Replied 9 Reply rate 23%");
    expect(text).toContain("Write more by X DM, less by Email");
    expect(text).toContain("X DM 8 of 20 40%");
    expect(text).toContain("Email 1 of 20 5%");
    expect(text).toContain("Uses one Claude action.");
    expect(text).not.toContain("By product");
  });

  it("shows the last review with how much Claude read", async () => {
    await db.insert(successReviews).values({
      id: "srv_page",
      workspaceId: workspace.id,
      result: { summary: "Short questions got answers.", answered: ["They ask one thing."], ignored: [], changes: ["Ask one thing."], read: { answered: 9, ignored: 15 }, written: 40, replied: 9 },
      createdAt: new Date("2026-12-28T09:00:00Z"),
    });
    const text = await page();
    expect(text).toContain("Short questions got answers.");
    expect(text).toContain("from 9 answered messages and 15 unanswered");
    expect(text).toContain("Review again");
    expect(text).not.toContain("The unanswered ones");
  });
});
