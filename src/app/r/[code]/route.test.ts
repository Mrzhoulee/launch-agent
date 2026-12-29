import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeAll, expect, it } from "vitest";
import { getDb, type Db } from "@/lib/db";
import { launches, links } from "@/lib/db/schema";
import { createWorkspace } from "@/lib/store";
import { GET } from "./route";

let db: Db;
const visit = (agent?: string) =>
  GET(new NextRequest("https://www.ignita.dev/r/abc12345", { headers: agent ? { "user-agent": agent } : {} }), { params: Promise.resolve({ code: "abc12345" }) });
const clicks = async () => (await db.select({ n: links.clicks }).from(links).where(eq(links.code, "abc12345")))[0]?.n;

beforeAll(async () => {
  db = await getDb();
  const ws = await createWorkspace(db, { name: "Acme", timezone: "UTC" });
  const now = new Date();
  await db.insert(launches).values({ id: "lch_r", workspaceId: ws.id, name: "Fylla", type: "growth", product: "Forms", audience: "Accountants", goal: "10", link: "https://example.com", launchDate: "2026-12-20", channels: ["x"], contacts: [], createdAt: now });
  await db.insert(links).values({ code: "abc12345", workspaceId: ws.id, launchId: "lch_r", channel: "x", url: "https://example.com/?utm_source=x", createdAt: now });
});

it("counts a person's click, and sends preview bots on without counting them", async () => {
  const person = await visit("Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Version/19.1 Mobile/15E148 Safari/604.1");
  expect(person.headers.get("location")).toBe("https://example.com/?utm_source=x");
  expect(await clicks()).toBe(1);
  for (const agent of ["Twitterbot/1.0", "facebookexternalhit/1.1", undefined]) {
    const res = await visit(agent);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://example.com/?utm_source=x");
  }
  expect(await clicks()).toBe(1);
});
