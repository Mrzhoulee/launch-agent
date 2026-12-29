import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({ session: null as unknown, refreshed: [] as string[] }));
vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => current.session }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => void current.refreshed.push(path) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT FOUND");
  },
  useRouter: () => ({ refresh: () => undefined }),
}));

import { scoreLaunchAction } from "@/app/actions/launch-score";
import { signUp } from "@/lib/accounts";
import { getDb, type Db } from "@/lib/db";
import { launches, launchScores, type User, type Workspace } from "@/lib/db/schema";
import { LAUNCH_CHECKS, type LaunchScoreReport } from "@/lib/types";
import LaunchesPage from "../../page";
import LaunchPage from "../page";
import LaunchSuccessPage from "./page";

const DAY = 86_400_000;
const day = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
let db: Db;
let mia: { user: User; workspace: Workspace };
let ben: { user: User; workspace: Workspace };

const as = (who: { user: User; workspace: Workspace }) => void (current.session = { db, ...who, role: "owner" });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const page = async (id: string) => text(renderToStaticMarkup(await LaunchSuccessPage({ params: Promise.resolve({ id }) })));
const launchPage = async (id: string) => text(renderToStaticMarkup(await LaunchPage({ params: Promise.resolve({ id }) })));

const launch = (id: string, launchDate: string) =>
  db.insert(launches).values({ id, workspaceId: mia.workspace.id, name: "Fylla", type: "product", product: "Forms", audience: "Accountants", goal: "200 signups", launchDate, channels: ["x"], contacts: [], plannedBy: "claude", createdAt: new Date() });
const report = (score: number): LaunchScoreReport => ({
  score,
  verdict: "Too few people will hear about it.",
  biggestRisk: "Nobody to tell on the day.",
  checks: LAUNCH_CHECKS.map((id) => ({ id, score: id === "reach" ? 2 : 6, why: `Why ${id}.`, fix: `Fix ${id}.` })),
  facts: ["Nobody on this launch's outreach list"],
  notes: "300 emails",
});

beforeAll(async () => {
  db = await getDb();
  const make = (name: string, email: string) => signUp(db, { name, email, company: name, password: "a long password", timezone: "UTC" });
  mia = await make("Mia", "mia.score@example.com");
  ben = await make("Ben", "ben.score@example.com");
  await launch("lch_soon", day(10));
  await launch("lch_past", day(-5));
});

describe("the launch success rate", () => {
  it("offers a score before launch day, and shows none that was not made", async () => {
    as(mia);
    const text = await page("lch_soon");
    expect(text).toContain("What do you already have?");
    expect(text).toContain("Score this launch");
    expect(text).not.toMatch(/out of 100/);
    expect(await launchPage("lch_soon")).toContain("How likely is this launch to reach its goal?");
  });

  it("does not score a launch that already happened", async () => {
    as(mia);
    expect(await page("lch_past")).toContain("Launch day has passed. The report shows how it really went.");
    expect(await launchPage("lch_past")).not.toContain("Success rate");
  });

  it("shows the score as an opinion, what to fix first, and how it moved", async () => {
    as(mia);
    await db.insert(launchScores).values([
      { id: "lsc_1", workspaceId: mia.workspace.id, launchId: "lch_soon", report: report(41), createdAt: new Date(Date.now() - DAY) },
      { id: "lsc_2", workspaceId: mia.workspace.id, launchId: "lch_soon", report: report(55), createdAt: new Date() },
    ]);
    const text = await page("lch_soon");
    expect(text).toContain("Could go either way Up 14 from 41");
    expect(text).toContain("This is Claude's opinion before you start, not a measured number. The score is the average of the 8 checks below.");
    expect(text).toMatch(/Fix these first Reach Up to 10 points Fix reach\. Find people in Sales/);
    expect(text).toContain("You said: 300 emails");
    expect(text).toMatch(/Earlier scores 41 out of 100/);
    expect(await launchPage("lch_soon")).toContain("Claude's opinion before you start, not a measured number.");
    expect(text + (await launchPage("lch_soon"))).not.toMatch(/\d%/);
    expect(renderToStaticMarkup(await LaunchesPage())).toMatch(/Success rate (<!-- -->)?55(<!-- -->)? out of 100/);
  });

  it("belongs to its workspace", async () => {
    as(ben);
    await expect(page("lch_soon")).rejects.toThrow("NOT FOUND");
    expect(await scoreLaunchAction("lch_soon", "")).toEqual({ error: "That launch no longer exists." });
  });

  it("says why when Claude cannot score it", async () => {
    as(mia);
    expect(await scoreLaunchAction("lch_past", "")).toEqual({ error: "Launch day has passed. The report shows how it really went." });
    expect((await scoreLaunchAction("lch_soon", "")).error).toContain("Claude is not connected");
    expect(current.refreshed).toEqual([]);
  });
});
