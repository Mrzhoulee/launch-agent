import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => current.session }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT FOUND");
  },
  usePathname: () => "/app/admin/usr_1",
  useRouter: () => ({ refresh: () => undefined }),
}));

import { Nav } from "@/components/nav";
import { signUp } from "@/lib/accounts";
import { recordClaudeCall } from "@/lib/billing/claude-calls";
import { getDb, type Db } from "@/lib/db";
import { claudeMessages, type User, type Workspace } from "@/lib/db/schema";
import { OWNER_EMAIL } from "@/lib/presence";
import OnlinePage from "../online/page";
import AdminPage from "./page";
import AdminPersonPage from "./[userId]/page";

let db: Db;
let owner: { user: User; workspace: Workspace };
let mailbox: { user: User; workspace: Workspace };
let mia: { user: User; workspace: Workspace };

const as = (who: { user: User; workspace: Workspace }) => {
  current.session = { db, ...who, role: "owner" };
};
const personPage = (userId: string) => AdminPersonPage({ params: Promise.resolve({ userId }) });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

beforeAll(async () => {
  db = await getDb();
  const make = (name: string, email: string, company: string) => signUp(db, { name, email, company, password: "a long password", timezone: "Asia/Bangkok" });
  owner = await make("Otto", OWNER_EMAIL, "Ignita");
  mailbox = await make("Admin", "admin@ignita.dev", "Admin");
  mia = await make("Mia", "mia.pages@example.com", "Acme");
  await recordClaudeCall({ workspaceId: mia.workspace.id, userId: mia.user.id, feature: "find_people", model: "claude-opus-5-5", requests: [{ input_tokens: 50_000, output_tokens: 1_000 }] });
  await db.insert(claudeMessages).values({ id: "msg_pages", workspaceId: mia.workspace.id, userId: mia.user.id, role: "user", content: "my secret launch idea", changes: [], createdAt: new Date() });
});

describe("the admin pages", () => {
  it("do not exist for anyone but the founder", async () => {
    process.env.ADMIN_EMAILS = mia.user.email;
    as(mia);
    await expect(AdminPage()).rejects.toThrow("NOT FOUND");
    await expect(personPage(mia.user.id)).rejects.toThrow("NOT FOUND");
    delete process.env.ADMIN_EMAILS;
  });

  it("show the founder who used what, without what people wrote to Claude", async () => {
    as(owner);
    const all = text(renderToStaticMarkup(await AdminPage()));
    expect(all).toContain("mia.pages@example.com");
    expect(all).toContain("Finding people 1 $0.22");
    expect(all).toContain("Messaged Claude");
    const one = text(renderToStaticMarkup(await personPage(mia.user.id)));
    expect(one).toContain("Acme , Free plan");
    expect(one).toContain("Finding people: 1 Claude action, $0.22");
    for (const page of [all, one]) expect(page).not.toContain("secret launch idea");
  });

  it("leave the founder's own clicks out of the activity list, and keep them on the founder's page", async () => {
    as(owner);
    const html = renderToStaticMarkup(await AdminPage());
    const list = text(html.slice(html.indexOf('id="activity-heading"')));
    expect(list).toContain("Mia");
    expect(list).toContain("Signed up");
    expect(list).not.toContain("Otto");
    expect(html).toContain(`href="/app/admin/${owner.user.id}"`);
    expect(text(renderToStaticMarkup(await personPage(owner.user.id)))).toContain("Signed up");
  });

  it("open for Ignita's own mailbox too, with both of the founder's accounts left out of the activity list", async () => {
    as(mailbox);
    const html = renderToStaticMarkup(await AdminPage());
    expect(text(html)).toContain("mia.pages@example.com");
    const list = text(html.slice(html.indexOf('id="activity-heading"')));
    expect(list).toContain("Mia");
    expect(list).not.toContain("Otto");
    // The admin page links to Online now, so that has to open as well.
    expect(text(renderToStaticMarkup(await OnlinePage()))).toContain("Online now");
    await expect(personPage(mia.user.id)).resolves.toBeTruthy();
  });

  it("say not found for a person who does not exist", async () => {
    as(owner);
    await expect(personPage("usr_nobody")).rejects.toThrow("NOT FOUND");
  });
});

describe("the menu", () => {
  it("links to the admin page only for the founder", () => {
    expect(renderToStaticMarkup(<Nav waiting={0} />)).not.toContain("/app/admin");
    const menu = renderToStaticMarkup(<Nav waiting={0} admin />);
    expect(menu).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/app\/admin"/);
  });
});
