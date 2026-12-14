import { describe, expect, it } from "vitest";
import { replyChance, wordCount } from "./score";

const hook = "launching Fylla on Product Hunt next Tuesday";

const strong = [
  "Hi Dana,",
  "",
  "Saw you're launching Fylla on Product Hunt next Tuesday. Congrats on getting it this far.",
  "Most founders I talk to lose the first week after launch to posting and replying everywhere at once.",
  "I built Ignita, which drafts your launch posts, outreach and replies so you only approve them.",
  "Want me to send you a short plan for your launch week?",
  "",
  "[Your name]",
].join("\n");

const ids = (r: ReturnType<typeof replyChance>) => r.checks.filter((c) => !c.ok).map((c) => c.id);

describe("reply chance", () => {
  it("rates a short, specific message with an easy question as high", () => {
    const r = replyChance({ channel: "email", subject: "your launch week", message: strong, hook });
    expect(ids(r)).toEqual([]);
    expect(r.score).toBe(100);
    expect(r.level).toBe("high");
  });

  it("flags a message about yourself that asks for a call and carries a link", () => {
    const weak = [
      "Hi Dana,",
      "I hope this email finds you well. My name is Otto and I am the founder of Ignita, a revolutionary platform that will supercharge your growth.",
      "We help startups leverage AI. Our customers love it. We built it with a world class team.",
      "Can we hop on a quick 30 minute call this week? Book here: https://cal.com/otto",
    ].join("\n");
    const r = replyChance({ channel: "email", subject: "AMAZING OFFER for your startup!!!", message: weak, hook });
    expect(ids(r)).toEqual(expect.arrayContaining(["specific", "aboutThem", "opener", "smallAsk", "noLink", "noHype", "subject"]));
    expect(r.level).toBe("low");
  });

  it("lists the hype words it found in the fix", () => {
    const r = replyChance({ channel: "x", subject: "", message: "Your launch looks great. Ignita is a game changer that will unlock growth. Want a look?", hook: "" });
    const hype = r.checks.find((c) => c.id === "noHype")!;
    expect(hype.ok).toBe(false);
    expect(hype.fix).toMatch(/game changer/);
    expect(hype.fix).toMatch(/unlock/);
  });

  it("needs the message to end on a question, ignoring the sign off", () => {
    const noQuestion = strong.replace("Want me to send you a short plan for your launch week?", "Let me know if you want a short plan for your launch week.");
    expect(ids(replyChance({ channel: "email", subject: "your launch week", message: noQuestion, hook }))).toContain("question");
  });

  it("counts a detail about them only when the message uses it", () => {
    const generic = strong.replace("Saw you're launching Fylla on Product Hunt next Tuesday. Congrats on getting it this far.", "Hope things are going well with your startup.");
    expect(ids(replyChance({ channel: "email", subject: "your launch week", message: generic, hook }))).toContain("specific");
    expect(ids(replyChance({ channel: "email", subject: "your launch week", message: strong, hook: "" }))).toContain("specific");
  });

  it("uses each channel's length limit", () => {
    const long = `${"Your team ships fast and you clearly care about the details. ".repeat(8)}Worth a look?`;
    expect(wordCount(long)).toBeGreaterThan(80);
    expect(ids(replyChance({ channel: "x", subject: "", message: long, hook: "" }))).toContain("length");
    expect(ids(replyChance({ channel: "email", subject: "a note", message: long, hook: "" }))).not.toContain("length");
  });

  it("checks the subject only for email", () => {
    const r = replyChance({ channel: "linkedin", subject: "", message: strong.replace("[Your name]", ""), hook });
    expect(r.checks.some((c) => c.id === "subject")).toBe(false);
  });

  it("flags the founder's own domain as a link", () => {
    const withDomain = strong.replace("so you only approve them.", "so you only approve them. See ignita.dev.");
    expect(ids(replyChance({ channel: "email", subject: "your launch week", message: withDomain, hook, ownDomain: "ignita.dev" }))).toContain("noLink");
  });
});
