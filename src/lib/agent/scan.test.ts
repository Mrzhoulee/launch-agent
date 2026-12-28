import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { productScans, type Workspace } from "../db/schema";
import { createWorkspace } from "../store";
import type { Page } from "../page-reader";
import { getScan, hashIp, normalizeScanLink, overallScore, runScan, scanKey, ScanError, VISITOR_DAILY } from "./scan";

const PAGE: Page = {
  url: "https://acme.dev/",
  title: "Acme: revenue answers in one click",
  description: "Acme explains why your revenue moved.",
  text: "Acme reads your Stripe data and tells you in plain words why revenue went up or down this week. Built for SaaS founders. Start free. ".repeat(4),
};

const check = (score: number) => ({ score, found: "The headline says it.", feedback: "Clear enough.", fix: "Add a number." });
const answer = {
  productName: "Acme",
  verdict: "A clear pitch with no proof yet.",
  biggestRisk: "Nobody can tell it works.",
  pitch: check(8),
  audience: check(7),
  proof: check(1),
  pricing: check(12),
  action: check(6),
  reach: check(-3),
};

function deps(page: Page = PAGE) {
  const ask = vi.fn(async (opts: { onCost?: (m: string, c: number | null) => void; workspaceId: string | null; charge?: boolean }) => {
    opts.onCost?.("claude-test", 1234);
    return answer;
  });
  return { read: vi.fn(async () => page), ask: ask as never, askMock: ask };
}

let db: Db;
let ws: Workspace;

beforeAll(async () => {
  db = await getDb();
  ws = await createWorkspace(db, { name: "Scan team", timezone: "Asia/Bangkok" });
});

describe("links", () => {
  it("adds https and refuses things that are not web links", () => {
    expect(normalizeScanLink("acme.dev")).toBe("https://acme.dev/");
    expect(() => normalizeScanLink("")).toThrow(ScanError);
    expect(() => normalizeScanLink("ftp://acme.dev")).toThrow(ScanError);
    expect(() => normalizeScanLink("not a link")).toThrow(ScanError);
  });

  it("treats the same page typed two ways as one", () => {
    expect(scanKey("https://www.Acme.dev/")).toBe(scanKey("http://acme.dev"));
    expect(scanKey("https://acme.dev/pricing/")).toBe("acme.dev/pricing");
    expect(scanKey("https://acme.dev/#top")).toBe("acme.dev");
  });

  it("never keeps the address itself", () => {
    expect(hashIp("1.2.3.4")).not.toContain("1.2.3.4");
    expect(hashIp("1.2.3.4")).toBe(hashIp("1.2.3.4"));
    expect(hashIp("1.2.3.4")).not.toBe(hashIp("1.2.3.5"));
  });
});

describe("score", () => {
  it("is the average of the checks out of 100", () => {
    expect(overallScore([{ score: 10 }, { score: 5 }])).toBe(75);
    expect(overallScore([])).toBe(0);
  });
});

describe("runScan", () => {
  it("scores the page, keeps scores between 0 and 10, and saves the report", async () => {
    const d = deps();
    const row = await runScan(db, "acme.dev", { workspaceId: null, ipHash: "visitor-a" }, d);
    expect(row.report.checks.map((c) => c.id)).toEqual(["pitch", "audience", "proof", "pricing", "action", "reach"]);
    expect(row.report.checks.map((c) => c.score)).toEqual([8, 7, 1, 10, 6, 0]);
    expect(row.report.score).toBe(Math.round((32 / 6) * 10));
    expect(row.report.productName).toBe("Acme");
    expect(row.costMicros).toBe(1234);
    expect(row.model).toBe("claude-test");
    expect(d.askMock).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: null, charge: false, feature: "scan" }));
    expect((await getScan(db, row.id))?.report.verdict).toBe(answer.verdict);
  });

  it("reuses a report from the last day without asking Claude again", async () => {
    const d = deps();
    const first = await runScan(db, "https://www.acme.dev", { workspaceId: null, ipHash: "visitor-b" }, d);
    expect(d.askMock).not.toHaveBeenCalled();
    const later = await runScan(db, "https://acme.dev", { workspaceId: null, ipHash: "visitor-b" }, { ...deps(), now: new Date(Date.now() + 25 * 60 * 60 * 1000) });
    expect(later.id).not.toBe(first.id);
  });

  it("gives a visitor a few free scans a day", async () => {
    for (let i = 0; i < VISITOR_DAILY; i++) await runScan(db, `site${i}.dev`, { workspaceId: null, ipHash: "visitor-c" }, deps());
    await expect(runScan(db, "another.dev", { workspaceId: null, ipHash: "visitor-c" }, deps())).rejects.toThrow(/free scans/);
    // Someone else still can.
    await expect(runScan(db, "another.dev", { workspaceId: null, ipHash: "visitor-d" }, deps())).resolves.toBeTruthy();
  });

  it("stops visitors when the day's free scans are full, but not signed in teams", async () => {
    vi.stubEnv("SCAN_DAILY_LIMIT", "1");
    try {
      await expect(runScan(db, "full.dev", { workspaceId: null, ipHash: "visitor-e" }, deps())).rejects.toThrow(/full for today/);
      const row = await runScan(db, "full.dev", { workspaceId: ws.id, userId: null, ipHash: "visitor-e" }, deps());
      expect(row.workspaceId).toBe(ws.id);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("explains a page with almost no text instead of scoring it", async () => {
    const d = deps({ url: "https://empty.dev/", title: "", description: "", text: "Loading" });
    await expect(runScan(db, "empty.dev", { workspaceId: null, ipHash: "visitor-f" }, d)).rejects.toThrow(/almost no text/);
    expect(d.askMock).not.toHaveBeenCalled();
  });

  it("finds no report for a made up id", async () => {
    expect(await getScan(db, "scan_nope")).toBeNull();
    expect(await getScan(db, "../etc")).toBeNull();
    const rows = await db.select().from(productScans);
    expect(rows.length).toBeGreaterThan(0);
  });
});
