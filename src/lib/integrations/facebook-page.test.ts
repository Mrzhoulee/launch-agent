import { beforeEach, describe, expect, it, vi } from "vitest";
import { signInFinish, SignInProblem } from "./oauth";

/** Finding the Page after Facebook sign in, including Pages Facebook leaves out of its list. */

let listed: object[] = [];
let picked: string[] = [];
let calls: string[] = [];

beforeEach(() => {
  vi.stubEnv("FACEBOOK_CLIENT_ID", "app");
  vi.stubEnv("FACEBOOK_CLIENT_SECRET", "secret");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  listed = [];
  picked = [];
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = String(input);
      calls.push(url);
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url.includes("/oauth/access_token")) return json({ access_token: "user" });
      if (url.includes("/me/accounts")) return json({ data: listed });
      if (url.includes("/debug_token")) return json({ data: { scopes: ["pages_show_list"], granular_scopes: [{ scope: "pages_show_list", target_ids: picked }, { scope: "pages_manage_posts", target_ids: picked }, { scope: "business_management", target_ids: ["biz"] }] } });
      if (url.includes("/99?")) return json({ error: { message: "No access" } }, 400);
      if (url.includes("/55?")) return json({ id: "55", name: "Ignita", access_token: "page" });
      return json({});
    }),
  );
});

const finish = () => signInFinish("facebook", "code", "verifier");

describe("Facebook Page sign in", () => {
  it("uses a Page from the list without looking further", async () => {
    listed = [{ id: "1", name: "No posting", access_token: "a", tasks: ["ANALYZE"] }, { id: "2", name: "Mine", access_token: "b", tasks: ["CREATE_CONTENT"] }];
    expect(await finish()).toEqual({ secrets: { pageId: "2", pageToken: "b", pageName: "Mine" }, label: "Mine" });
    expect(calls.some((u) => u.includes("debug_token"))).toBe(false);
  });

  it("finds a picked Page that Facebook left out of the list", async () => {
    picked = ["99", "55"];
    expect(await finish()).toEqual({ secrets: { pageId: "55", pageToken: "page", pageName: "Ignita" }, label: "Ignita" });
    expect(calls.filter((u) => /\/(99|55|biz)\?/.test(u))).toHaveLength(2);
  });

  it("says when there is no Page at all", async () => {
    await expect(finish()).rejects.toMatchObject({ code: "facebook_no_page" });
    await expect(finish()).rejects.toBeInstanceOf(SignInProblem);
  });

  it("says when the person's role on the Page is too small", async () => {
    listed = [{ id: "1", name: "Theirs", access_token: "a", tasks: ["ANALYZE"] }];
    await expect(finish()).rejects.toMatchObject({ code: "facebook_page_role" });
  });
});
