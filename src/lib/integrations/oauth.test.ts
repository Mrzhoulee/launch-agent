import { afterEach, describe, expect, it } from "vitest";
import { linkedinText, signInReady, signInStart } from "./oauth";

afterEach(() => {
  delete process.env.X_CLIENT_ID;
  delete process.env.X_CLIENT_SECRET;
  delete process.env.SLACK_CLIENT_ID;
  delete process.env.SLACK_CLIENT_SECRET;
});

describe("sign in with a tool", () => {
  it("is offered only when the server has the app keys", () => {
    expect(signInReady("x")).toBe(false);
    process.env.X_CLIENT_ID = "id";
    process.env.X_CLIENT_SECRET = "secret";
    expect(signInReady("x")).toBe(true);
  });

  it("builds the X sign in link with PKCE and the posting scopes", () => {
    process.env.X_CLIENT_ID = "id";
    process.env.X_CLIENT_SECRET = "secret";
    const { url, state, verifier } = signInStart("x");
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(u.searchParams.get("state")).toBe(state);
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).not.toBe(verifier);
    expect(u.searchParams.get("scope")).toBe("tweet.read tweet.write users.read offline.access");
    expect(u.searchParams.get("redirect_uri")).toMatch(/\/api\/connect\/oauth\/x\/callback$/);
  });

  it("asks Slack for a channel webhook", () => {
    process.env.SLACK_CLIENT_ID = "id";
    process.env.SLACK_CLIENT_SECRET = "secret";
    const u = new URL(signInStart("slack").url);
    expect(u.searchParams.get("scope")).toBe("incoming-webhook");
    expect(u.searchParams.get("code_challenge")).toBeNull();
  });

  it("keeps LinkedIn post text exactly as written", () => {
    expect(linkedinText("Launch day (finally) #buildinpublic @otto")).toBe("Launch day \\(finally\\) \\#buildinpublic \\@otto");
  });
});
