import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, Workspace } from "../db/schema";
import type { ActionPayload } from "../types";
import { decidedMessage, draftMessage, draftVersion, type Draft } from "./message";

const NOW = new Date("2027-01-10T09:00:00Z");
const workspace = { timezone: "Asia/Bangkok", bannedWords: [] as string[] } as unknown as Workspace;

function draft(payload: ActionPayload, fields: Partial<Action> = {}, more: Partial<Draft> = {}): Draft {
  const action = {
    id: "acn_1",
    launchId: "lch_1",
    integrationId: "x",
    kind: payload.kind,
    payload,
    status: "pending",
    scheduledFor: new Date("2027-01-14T11:00:00Z"),
    assets: [],
    ...fields,
  } as unknown as Action;
  return { action, launchName: "Trail Notes", taskTitle: "Launch day post", youPost: false, ...more };
}

type Block = { type: string; text?: { type: string; text: string }; elements?: { action_id?: string; text?: { text: string } | string; value?: string; url?: string; style?: string }[] };
const blocksOf = (m: { blocks: unknown[] }) => m.blocks as Block[];
const shown = (m: { blocks: unknown[] }) => blocksOf(m).filter((b) => b.text?.type === "plain_text").map((b) => b.text!.text).join("\n");
const heading = (m: { blocks: unknown[] }) => blocksOf(m)[0]!.text!.text;
const notes = (m: { blocks: unknown[] }) => blocksOf(m).filter((b) => b.type === "context").flatMap((b) => b.elements!.map((e) => String(e.text))).join("\n");
const buttons = (m: { blocks: unknown[] }) => blocksOf(m).filter((b) => b.type === "actions").flatMap((b) => b.elements!.map((e) => e.action_id));

beforeEach(() => vi.stubEnv("APP_URL", "https://www.ignita.dev"));

describe("a draft in Slack", () => {
  it("says what it is and when it goes out, shows the full text, and has the three buttons", () => {
    const d = draft({ kind: "post", text: "Planning a hike took longer than the hike.\n\nSo I built this." });
    const m = draftMessage(workspace, d, { now: NOW });
    expect(m.text).toBe("X post for Trail Notes needs your OK");
    expect(heading(m)).toBe("*X: Launch day post*\nTrail Notes. Goes out Thu, Jan 14, 6:00 PM.");
    expect(shown(m)).toBe("Planning a hike took longer than the hike.\n\nSo I built this.");
    expect(buttons(m)).toEqual(["approve", "deny", "open"]);
    const [approve, , open] = blocksOf(m).at(-1)!.elements!;
    expect(approve).toMatchObject({ style: "primary", value: `acn_1.${draftVersion(d.action)}` });
    expect(open!.url).toBe("https://www.ignita.dev/app?launch=lch_1");
  });

  it("leaves finished videos to Ignita, where the person can watch them", () => {
    const clip = { kind: "clip" as const, hook: "Hook", caption: "Caption", shots: [], lengthSeconds: 20, videoUrl: "https://cdn.example.com/v.mp4" };
    const m = draftMessage(workspace, draft(clip, { integrationId: "youtube" }), { now: NOW });
    expect(buttons(m)).toEqual(["deny", "open"]);
    expect(notes(m)).toContain("Watch it and approve it in Ignita.");
    expect(m.text).toContain("needs your OK");
  });

  it("says a late one goes out right away", () => {
    const m = draftMessage(workspace, draft({ kind: "post", text: "Late" }, { scheduledFor: new Date("2027-01-09T00:00:00Z") }), { now: NOW });
    expect(heading(m)).toContain("Goes out as soon as you approve.");
  });

  it("shows who an email goes to, its subject and its body", () => {
    const email = { kind: "email" as const, to: "sam@club.example", toName: "Sam Lee", subject: "A free tee", body: "Hi Sam,\n\nWant one?" };
    const m = draftMessage(workspace, draft(email, { integrationId: "gmail" }), { now: NOW });
    expect(m.text).toBe("Gmail email for Trail Notes needs your OK");
    expect(heading(m)).toContain("\nTo Sam Lee (sam@club.example)");
    expect(shown(m)).toBe("Subject: A free tee\n\nHi Sam,\n\nWant one?");
    const nobody = draftMessage(workspace, draft({ ...email, to: "", toName: "" }, { integrationId: "gmail" }), { now: NOW });
    expect(heading(nobody)).toContain("\nNo recipient yet. It will be saved as a draft.");
  });

  it("shows everything in an event, a clip, a listing, an article and a newsletter", () => {
    const text = (p: ActionPayload) => shown(draftMessage(workspace, draft(p), { now: NOW }));
    expect(text({ kind: "event", title: "War room", description: "Watch sales.", date: "2027-01-14", time: "08:00", durationMinutes: 120, attendees: ["sam@club.example"] })).toBe(
      "War room\nThu, Jan 14 at 08:00 for 2 hours\nInvites sam@club.example\n\nWatch sales.",
    );
    expect(text({ kind: "event", title: "War room", description: "", date: "2027-01-14", time: "08:00", durationMinutes: 30, attendees: [] })).toBe(
      "War room\nThu, Jan 14 at 08:00 for 30 minutes\nInternal, no invites",
    );
    expect(text({ kind: "clip", hook: "Lost again?", caption: "Never lost.", shots: ["Map", "Phone"], lengthSeconds: 20 })).toBe(
      "Lost again?\n\n1. Map\n2. Phone\n\nCaption: Never lost.\n\nAbout 20 seconds",
    );
    expect(text({ kind: "listing", title: "Trail Notes", tagline: "Hike notes", body: "For hikers.", firstComment: "Hi, I made this." })).toBe(
      "Trail Notes\nHike notes\n\nFor hikers.\n\nFirst comment:\nHi, I made this.",
    );
    expect(text({ kind: "article", title: "Why notes", body: "Because.", tags: ["hiking"] })).toBe("Why notes\nTags: hiking\n\nBecause.");
    expect(text({ kind: "newsletter", subject: "We are live", previewText: "Come see", body: "Hello." })).toBe("Subject: We are live\nPreview: Come see\n\nHello.");
  });

  it("never lets typed text act as Slack formatting", () => {
    const d = draft({ kind: "post", text: "<!channel> <https://evil.example|bank>" }, {}, { launchName: "A <!here> & B", taskTitle: "<!channel>" });
    const m = draftMessage(workspace, d, { now: NOW });
    expect(heading(m)).toContain("*X: &lt;!channel&gt;*\nA &lt;!here&gt; &amp; B.");
    expect(m.text).toBe("X post for A &lt;!here&gt; &amp; B needs your OK");
    expect(blocksOf(m).find((b) => b.text?.text.includes("evil"))!.text!.type).toBe("plain_text");
  });

  it("says when an image comes with it and when the person posts it themselves", () => {
    const image = { type: "image" as const, id: "med_1", url: "/api/media/med_1", label: "Social" };
    const m = draftMessage(workspace, draft({ kind: "post", text: "Hi" }, { integrationId: "reddit", assets: [image] }, { youPost: true }), { now: NOW });
    expect(notes(m)).toBe("Goes out with an image. Open Ignita to see it.\nAfter you approve, you post it yourself in Reddit. Ignita fills it in for you.");
  });

  it("splits long text between words, inside Slack's limit", () => {
    const body = Array.from({ length: 900 }, (_, i) => `word${i}`).join(" ");
    const m = draftMessage(workspace, draft({ kind: "email", to: "a@b.example", toName: "", subject: "S", body }, { integrationId: "gmail" }), { now: NOW });
    const parts = blocksOf(m).filter((b) => b.text?.type === "plain_text").map((b) => b.text!.text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length > 0 && p.length <= 3000)).toBe(true);
    expect(parts.join(" ")).toBe(`Subject: S\n\n${body}`);
    expect(buttons(m)).toContain("approve");
  });
});

describe("a draft that cannot be approved from Slack", () => {
  it("says what to fix, without an Approve button", () => {
    const m = draftMessage(workspace, draft({ kind: "post", text: "Hi [club name]" }), { now: NOW });
    expect(m.text).toBe("X post for Trail Notes needs a fix before it can go out");
    expect(buttons(m)).toEqual(["deny", "open"]);
    expect(notes(m)).toBe("Fix this in Ignita first: Fill in [club name] before approving.");
  });

  it("asks people to read a very long one in Ignita", () => {
    const m = draftMessage(workspace, draft({ kind: "article", title: "Long", body: "a b ".repeat(3000), tags: [] }), { now: NOW });
    expect(buttons(m)).toEqual(["deny", "open"]);
    expect(notes(m)).toBe("This one is too long to show here. Read and approve it in Ignita.");
    expect(shown(m).length).toBeLessThanOrEqual(3000);
  });
});

describe("the version on a button", () => {
  it("changes when the text, the time or the image changes", () => {
    const base = draft({ kind: "post", text: "Hi" }).action;
    const image = { type: "image" as const, id: "med_1", url: "/api/media/med_1", label: "Social" };
    const others = [
      { ...base, payload: { kind: "post" as const, text: "Hi!" } },
      { ...base, scheduledFor: new Date("2027-01-14T11:05:00Z") },
      { ...base, assets: [image] },
    ];
    expect(draftVersion({ ...base })).toBe(draftVersion(base));
    expect(new Set([base, ...others].map(draftVersion)).size).toBe(4);
  });
});

describe("after someone decided", () => {
  it("keeps the text, says what happened, and leaves nothing to decide", () => {
    const m = decidedMessage(draft({ kind: "post", text: "Hi" }), "Denied by Maya Chen. It will not go out.");
    expect(m.text).toBe("Denied by Maya Chen. It will not go out.");
    expect(heading(m)).toBe("*X: Launch day post*\nTrail Notes");
    expect(shown(m)).toBe("Hi");
    expect(notes(m)).toBe("Denied by Maya Chen. It will not go out.");
    expect(buttons(m)).toEqual([]);
  });

  it("can offer one place to go", () => {
    const m = decidedMessage(draft({ kind: "post", text: "Hi" }), "Approved by Maya Chen. Posted to X.", { text: "See it", url: "https://x.com/maya/status/1" });
    expect(blocksOf(m).at(-1)!.elements).toEqual([{ type: "button", action_id: "open", text: { type: "plain_text", text: "See it" }, url: "https://x.com/maya/status/1" }]);
  });
});
