import { describe, expect, it } from "vitest";
import { parseContacts } from "./contacts";
import { validateWebhookUrl } from "./integrations/execute";
import { buildRawEmail } from "./integrations/google";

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
    const raw = buildRawEmail({
      to: "mia@example.com",
      toName: "Mia",
      subject: "Hello\r\nBcc: attacker@example.com",
      body: "Hi",
    });
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    expect(decoded).not.toMatch(/^Bcc:/m);
    expect(decoded).toContain("Subject: Hello Bcc: attacker@example.com");
  });

  it("rejects bad recipients", () => {
    expect(() => buildRawEmail({ to: "mia@example.com\nBcc: x@y.com", toName: "", subject: "s", body: "b" })).toThrow();
  });
});

describe("webhooks", () => {
  it("only accepts the tool's own host", () => {
    expect(validateWebhookUrl("slack", "https://hooks.slack.com/services/T/B/X")).toBeNull();
    expect(validateWebhookUrl("slack", "https://evil.example.com/hooks.slack.com/")).not.toBeNull();
    expect(validateWebhookUrl("discord", "http://discord.com/api/webhooks/1/abc")).not.toBeNull();
    expect(validateWebhookUrl("x", "https://x.com")).not.toBeNull();
  });
});
