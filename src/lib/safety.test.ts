import { describe, expect, it } from "vitest";
import { checkPayload } from "./checks";
import { parseContacts } from "./contacts";
import { parseCsv, toCsv } from "./csv";
import { validateFields } from "./integrations/fields";
import { buildRawEmail } from "./integrations/google";
import { linkFacets } from "./integrations/publish";
import { notionPageId } from "./integrations/prep";
import { clipToSrt } from "./srt";
import { isQuietHour, outsideQuietHours } from "./time";

describe("contacts", () => {
  it("reads the common formats and reports bad lines", () => {
    const { contacts, invalid } = parseContacts(
      ["Mia Chen, mia@example.com", "Sam Ortiz <sam@example.com>", "lee@example.com", "not an email", "mia@example.com"].join("\n"),
    );
    expect(contacts).toEqual([
      { name: "Mia Chen", email: "mia@example.com" },
      { name: "Sam Ortiz", email: "sam@example.com" },
      { name: "lee", email: "lee@example.com" },
    ]);
    expect(invalid).toEqual(["not an email"]);
  });
});

describe("email building", () => {
  it("cannot be used to add headers", () => {
    const raw = buildRawEmail({ to: "mia@example.com", toName: "Mia", subject: "Hello\r\nBcc: attacker@example.com", body: "Hi" });
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    expect(decoded).not.toMatch(/^Bcc:/m);
  });

  it("rejects bad recipients", () => {
    expect(() => buildRawEmail({ to: "mia@example.com\nBcc: x@y.com", toName: "", subject: "s", body: "b" })).toThrow();
  });
});

describe("connecting tools", () => {
  it("only accepts webhook URLs on the tool's own host", () => {
    expect(validateFields("slack", { url: "https://hooks.slack.com/services/T/B/X" }).ok).toBe(true);
    expect(validateFields("slack", { url: "https://evil.example.com/hooks.slack.com/" }).ok).toBe(false);
    expect(validateFields("discord", { url: "http://discord.com/api/webhooks/1/abc" }).ok).toBe(false);
    expect(validateFields("teams", { url: "https://prod-12.westus.logic.azure.com/workflows/abc" }).ok).toBe(true);
    expect(validateFields("automation", { url: "https://hooks.zapier.com/hooks/catch/1/abc" }).ok).toBe(true);
    expect(validateFields("automation", { url: "https://169.254.169.254/latest" }).ok).toBe(false);
  });

  it("checks tool specific formats", () => {
    expect(validateFields("telegram", { botToken: "123456:ABCDEFGHIJKLMNOPQRSTUVWX", chatId: "@launchnews" }).ok).toBe(true);
    expect(validateFields("telegram", { botToken: "nope", chatId: "@launchnews" }).ok).toBe(false);
    expect(validateFields("mailchimp", { apiKey: "abc-us21", audienceId: "x1", fromName: "Otto", replyTo: "hi@example.com" }).ok).toBe(true);
    expect(validateFields("mailchimp", { apiKey: "abc", audienceId: "x1", fromName: "Otto", replyTo: "hi@example.com" }).ok).toBe(false);
    const bsky = validateFields("bluesky", { handle: "@otto.bsky.social", appPassword: "abcd-efgh-ijkl-mnop" });
    expect(bsky.ok && bsky.label).toBe("@otto.bsky.social");
    expect(notionPageId("https://www.notion.so/Launches-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d")).toBe("1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d");
  });
});

describe("checks before approval", () => {
  it("flags placeholders, length and banned words", () => {
    expect(checkPayload({ kind: "post", text: "Live today: [link]" })).toEqual(["Fill in [link] before approving."]);
    expect(checkPayload({ kind: "post", text: "x".repeat(300) }, { limit: 280 })[0]).toContain("20 characters over");
    expect(checkPayload({ kind: "post", text: "A revolutionary tool" }, { bannedWords: ["revolutionary"] })[0]).toContain("revolutionary");
    expect(checkPayload({ kind: "post", text: "Fine and clear." }, { limit: 280, bannedWords: ["revolutionary"] })).toEqual([]);
  });
});

describe("csv", () => {
  it("parses quotes, commas in fields and semicolons", () => {
    expect(parseCsv('name,email\n"Chen, Mia",mia@example.com\n')).toEqual([["name", "email"], ["Chen, Mia", "mia@example.com"]]);
    expect(parseCsv("name;email\nSam;sam@example.com")).toEqual([["name", "email"], ["Sam", "sam@example.com"]]);
  });

  it("neutralizes spreadsheet formulas on export", () => {
    expect(toCsv([["=HYPERLINK(1)", "ok"]])).toBe("'=HYPERLINK(1),ok\r\n");
  });
});

describe("quiet hours", () => {
  it("handles windows across midnight and moves sends to when they end", () => {
    expect(isQuietHour(23, 22, 7)).toBe(true);
    expect(isQuietHour(6, 22, 7)).toBe(true);
    expect(isQuietHour(7, 22, 7)).toBe(false);
    expect(isQuietHour(12, null, null)).toBe(false);
    const late = new Date("2026-11-02T16:00:00Z"); // 23:00 in Bangkok
    expect(outsideQuietHours(late, "Asia/Bangkok", 22, 7).toISOString()).toBe("2026-11-03T00:00:00.000Z");
  });
});

describe("creative helpers", () => {
  it("builds caption files for CapCut", () => {
    const srt = clipToSrt({ kind: "clip", hook: "Hook", shots: ["One", "Two"], caption: "c", lengthSeconds: 9 });
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:02,900\nHook");
    expect(srt).toContain("3\n00:00:06,000 --> 00:00:09,000\nTwo");
  });

  it("makes links clickable on Bluesky with byte offsets", () => {
    const facets = linkFacets("Live 🚀 https://acme.example/r/abc today");
    expect(facets[0]!.index).toEqual({ byteStart: 10, byteEnd: 36 });
    expect(facets[0]!.features[0]!.uri).toBe("https://acme.example/r/abc");
  });
});
