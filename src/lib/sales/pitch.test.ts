import { describe, expect, it } from "vitest";
import { fillPitch, normalizePitch, pitchProblem } from "./pitch";
import { writeOutreach } from "./outreach";

const pitch = "hey [first name], [about them]. I built Ignita, it drafts your launch posts and you approve each one. want me to set up your plan free?";

describe("your pitch", () => {
  it("fills only the two spots and keeps every other word exactly", () => {
    const out = fillPitch(pitch, { firstName: "Dana", aboutThem: "saw Fylla launches on Product Hunt next Tuesday." });
    expect(out).toBe(
      "hey Dana, saw Fylla launches on Product Hunt next Tuesday. I built Ignita, it drafts your launch posts and you approve each one. want me to set up your plan free?",
    );
  });

  it("says hey there when the name is unknown", () => {
    expect(fillPitch(pitch, { firstName: "", aboutThem: "saw your launch" })).toMatch(/^hey there, saw your launch\. I built/);
  });

  it("needs exactly one [about them] spot", () => {
    expect(pitchProblem("I built Ignita. want a look?")).toMatch(/\[about them\]/);
    expect(pitchProblem("[about them] and [about them]")).toMatch(/once/);
    expect(pitchProblem(pitch)).toBeNull();
    expect(pitchProblem("")).toBeNull();
    expect(pitchProblem("x".repeat(1501) + "[about them]")).toMatch(/1,500/);
  });

  it("accepts the spots however they are typed", () => {
    expect(normalizePitch("Hey [Name], [About Them]!")).toBe("Hey [first name], [about them]!");
    expect(normalizePitch("hi [ first name ], [about them]")).toBe("hi [first name], [about them]");
  });

  it("asks Claude only for the line about them and builds the message from the founder's words", async () => {
    let prompt = "";
    const ask = (async (opts: { prompt: string; system: string }) => {
      prompt = opts.prompt;
      expect(opts.system).toMatch(/never change/i);
      return {
        firstName: "Dana",
        fit: "strong",
        fitReason: "Launching next week.",
        hook: "Launching on Product Hunt next Tuesday",
        whyNow: "Launch is days away",
        aboutThem: "saw Fylla launches on Product Hunt next Tuesday — big week",
        subject: "your launch",
        followUp1: "one idea for launch day: answer every comment fast.",
        followUp2: "should I close this out?",
      };
    }) as unknown as Parameters<typeof writeOutreach>[1];
    const out = await writeOutreach(
      {
        workspaceId: "w",
        workspace: { name: "Ignita", voice: "", bannedWords: [], senderName: "Otto" },
        launch: { name: "Ignita", product: "drafts posts", audience: "founders", voice: "", link: "", productBrief: null },
        prospect: { name: "Dana Lee", email: "dana@fylla.io", link: "", channel: "email", notes: "Launching on Product Hunt next Tuesday" },
        page: null,
        pageProblem: "no link was given.",
        pitch,
      },
      ask,
    );
    expect(prompt).toContain(pitch);
    expect(out.fromPitch).toBe(true);
    expect(out.message).toBe(
      "hey Dana, saw Fylla launches on Product Hunt next Tuesday, big week. I built Ignita, it drafts your launch posts and you approve each one. want me to set up your plan free?",
    );
    expect(out.subject).toBe("your launch");
  });
});
