import { describe, expect, it } from "vitest";
import { keptShare, polishText, PolishError } from "./polish";

const mine =
  "hey Dana, saw Fylla launches on Product Hunt next week. launch week is a lot to run alone. I built Ignita, it drafts the posts and replies and you approve each one. want me to build your plan free?";

function fakeAsk(text: string) {
  return (async () => ({ text })) as unknown as Parameters<typeof polishText>[0]["ask"];
}

describe("keptShare", () => {
  it("counts spacing, case and punctuation changes as keeping every word", () => {
    expect(keptShare(mine, mine.replace(/\. /g, ".\n\n").replace("hey", "Hey"))).toEqual({ kept: 1, added: 0 });
  });

  it("drops a little for a fixed typo and a lot for a rewrite", () => {
    const typo = "hey Dana, saw Fylla launhces on Product Hunt next week.";
    const fixed = "hey Dana, saw Fylla launches on Product Hunt next week.";
    expect(keptShare(typo, fixed).kept).toBeGreaterThan(0.85);
    const rewrite = "Hi Dana! Congrats on the upcoming Product Hunt launch for Fylla. Ignita can help you manage everything.";
    expect(keptShare(mine, rewrite).kept).toBeLessThan(0.5);
  });

  it("sees words Claude added", () => {
    expect(keptShare("want a look?", "want a quick look at this amazing tool?").added).toBeGreaterThan(0.4);
  });
});

describe("polishText", () => {
  it("keeps small fixes and reports the change", async () => {
    const messy = "hey Dana,  saw Fylla launches on Product Hunt next week.launch week is a lot to run alone.";
    const clean = "hey Dana, saw Fylla launches on Product Hunt next week. launch week is a lot to run alone.";
    const out = await polishText({ workspaceId: "w", text: messy, ask: fakeAsk(clean) });
    expect(out).toEqual({ text: clean, changed: true });
  });

  it("refuses a result that rewrites the founder's words", async () => {
    await expect(polishText({ workspaceId: "w", text: mine, ask: fakeAsk("Hi Dana! Congrats on the launch. Ignita can help you manage everything. Interested?") })).rejects.toThrow(
      PolishError,
    );
  });

  it("allows cutting words to fit a limit, but not adding new ones", async () => {
    const cut = "hey Dana, saw Fylla launches on Product Hunt next week. I built Ignita, it drafts the posts and replies. want me to build your plan free?";
    const out = await polishText({ workspaceId: "w", text: mine, limit: 140, ask: fakeAsk(cut) });
    expect(out.text).toBe(cut);
    await expect(
      polishText({ workspaceId: "w", text: mine, limit: 140, ask: fakeAsk(`${cut} it is the best tool for founders and growth teams everywhere`) }),
    ).rejects.toThrow(PolishError);
  });

  it("never returns long dashes and needs something to polish", async () => {
    const out = await polishText({ workspaceId: "w", text: "launch week, done", ask: fakeAsk("launch week — done") });
    expect(out.text).toBe("launch week, done");
    await expect(polishText({ workspaceId: "w", text: "   ", ask: fakeAsk("x") })).rejects.toThrow(/Write something first/);
  });
});
