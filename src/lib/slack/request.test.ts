import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fromSlack, readClick } from "./request";

const SECRET = "8f742231b10e8888abcd99yyyzzz85a5";
const NOW = new Date("2027-01-10T09:00:00Z");
const ts = (offset = 0) => String(Math.floor(NOW.getTime() / 1000) + offset);
const sign = (raw: string, t: string, secret = SECRET) => `v0=${createHmac("sha256", secret).update(`v0:${t}:${raw}`).digest("hex")}`;
const headers = (t: string | null, signature: string | null) => {
  const h = new Headers();
  if (t) h.set("x-slack-request-timestamp", t);
  if (signature) h.set("x-slack-signature", signature);
  return h;
};

beforeEach(() => vi.stubEnv("SLACK_SIGNING_SECRET", SECRET));

describe("is it really Slack", () => {
  const raw = "payload=%7B%7D";

  it("takes a request Slack signed", () => {
    expect(fromSlack(headers(ts(), sign(raw, ts())), raw, NOW)).toBe(true);
    expect(fromSlack(headers(ts(-299), sign(raw, ts(-299))), raw, NOW)).toBe(true);
  });

  it("refuses a wrong, changed, old or missing signature", () => {
    expect(fromSlack(headers(ts(), sign(raw, ts(), "someone else")), raw, NOW)).toBe(false);
    expect(fromSlack(headers(ts(), sign(raw, ts())), `${raw}&more=1`, NOW)).toBe(false);
    expect(fromSlack(headers(ts(-301), sign(raw, ts(-301))), raw, NOW)).toBe(false);
    expect(fromSlack(headers(ts(301), sign(raw, ts(301))), raw, NOW)).toBe(false);
    expect(fromSlack(headers(ts(), null), raw, NOW)).toBe(false);
    expect(fromSlack(headers(null, sign(raw, ts())), raw, NOW)).toBe(false);
    expect(fromSlack(headers("soon", sign(raw, "soon")), raw, NOW)).toBe(false);
  });

  it("refuses everything until the server has the signing secret", () => {
    vi.stubEnv("SLACK_SIGNING_SECRET", "");
    expect(fromSlack(headers(ts(), sign(raw, ts(), "")), raw, NOW)).toBe(false);
  });
});

describe("reading a tap", () => {
  const payload = (fields: Record<string, unknown> = {}, action: Record<string, unknown> = {}) =>
    new URLSearchParams({
      payload: JSON.stringify({
        type: "block_actions",
        team: { id: "T1", domain: "trailnotes" },
        user: { id: "U1", username: "maya", team_id: "T1" },
        response_url: "https://hooks.slack.com/actions/T1/1/abc",
        actions: [{ type: "button", action_id: "approve", value: "acn_1.0123456789abcdef", ...action }],
        ...fields,
      }),
    }).toString();

  it("knows who pressed what, and where to answer", () => {
    expect(readClick(payload())).toEqual({
      kind: "approve",
      draftId: "acn_1",
      version: "0123456789abcdef",
      teamId: "T1",
      slackId: "T1:U1",
      slackName: "maya",
      responseUrl: "https://hooks.slack.com/actions/T1/1/abc",
    });
    expect(readClick(payload({}, { action_id: "deny" }))?.kind).toBe("deny");
  });

  it("keeps people from another Slack apart, though they press in a shared channel", () => {
    expect(readClick(payload({ user: { id: "U1", username: "guest", team_id: "T9" } }))?.slackId).toBe("T9:U1");
    expect(readClick(payload({ user: { id: "U1", username: "maya" } }))?.slackId).toBe("T1:U1");
  });

  it("ignores the Open button and anything it does not know", () => {
    expect(readClick(payload({}, { action_id: "open", value: undefined }))).toBeNull();
    expect(readClick(payload({ type: "view_submission" }))).toBeNull();
    expect(readClick(payload({}, { value: "nonsense" }))).toBeNull();
    expect(readClick(payload({ team: null }))).toBeNull();
    expect(readClick("payload=not json")).toBeNull();
    expect(readClick("")).toBeNull();
  });

  it("only answers on Slack's own address", () => {
    expect(readClick(payload({ response_url: "https://evil.example/actions" }))).toBeNull();
    expect(readClick(payload({ response_url: undefined }))).toBeNull();
  });
});
