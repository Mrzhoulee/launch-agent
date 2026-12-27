import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({ session: null as unknown, path: "/app" }));
vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => current.session }));
vi.mock("next/navigation", () => ({
  usePathname: () => current.path,
  useRouter: () => ({ refresh: () => undefined }),
}));

import { signUp } from "@/lib/accounts";
import { chargeClaude } from "@/lib/billing/usage";
import { getDb, type Db } from "@/lib/db";
import { workspaces, type User } from "@/lib/db/schema";
import AppLayout from "./layout";

let db: Db;
let user: User;
let workspaceId: string;

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

async function page(role: "owner" | "member" = "owner", path = "/app"): Promise<string> {
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  current.session = { db, user, workspace, role };
  current.path = path;
  return renderToStaticMarkup(await AppLayout({ children: "page" }));
}

beforeAll(async () => {
  db = await getDb();
  const made = await signUp(db, { name: "Mia", email: "mia.layout@example.com", company: "Acme", password: "a long password", timezone: "UTC" });
  user = made.user;
  workspaceId = made.workspace.id;
  await db.update(workspaces).set({ bonusActions: 0 }).where(eq(workspaces.id, workspaceId));
  process.env.STRIPE_SECRET_KEY = "sk_test_x";
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the upgrade banner", () => {
  it("stays away while free actions are left", async () => {
    expect(text(await page())).not.toContain("You used all your free Claude actions");
  });

  it("offers Starter at the founding price once they are gone", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T05:00:00Z"), toFake: ["Date"] });
    for (let i = 0; i < 10; i++) await chargeClaude(workspaceId);
    const html = await page();
    expect(text(html)).toContain("You used all your free Claude actions");
    expect(text(html)).toContain("Get Starter for $4.50 a month");
    expect(text(html)).toContain("January 1");
    expect(html).toContain('href="/app/billing"');
    expect(html).toContain('href="/app/invite"');
  });

  it("sends members to an owner, since only owners can pay", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T05:00:00Z"), toFake: ["Date"] });
    const seen = text(await page("member"));
    expect(seen).toContain("Ask a workspace owner to upgrade");
    expect(seen).not.toContain("Get Starter");
  });

  it("is not repeated on the Billing page, which already shows the plans", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T05:00:00Z"), toFake: ["Date"] });
    expect(text(await page("owner", "/app/billing"))).not.toContain("You used all your free Claude actions");
  });

  it("shows the normal price after the founding offer ends", async () => {
    vi.useFakeTimers({ now: new Date("2027-04-02T05:00:00Z"), toFake: ["Date"] });
    for (let i = 0; i < 10; i++) await chargeClaude(workspaceId);
    const seen = text(await page());
    expect(seen).toContain("Get Starter for $9 a month");
    expect(seen).not.toContain("FOUNDING");
  });
});
