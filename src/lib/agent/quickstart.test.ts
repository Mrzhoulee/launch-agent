import { beforeEach, describe, expect, it } from "vitest";
import { PageError, type Page } from "../page-reader";
import { quickStart, QuickStartError, readSetup } from "./quickstart";

const TODAY = "2026-12-21";

const setup = {
  name: "Fylla launch",
  type: "product" as const,
  product: "Fylla turns any PDF into a smart form.",
  audience: "Operations teams",
  goal: "300 signups in the first week",
  goalTarget: 300,
  launchDate: "2027-01-04",
  link: "",
  channels: ["x" as const],
};

let reads: string[];
let prompts: string[];

const read = async (link: string): Promise<Page> => {
  reads.push(link);
  return { url: link, title: "Fylla", description: "Forms that fill themselves", text: "Fylla turns any PDF into a smart form." };
};

const failingRead = async (link: string): Promise<Page> => {
  reads.push(link);
  throw new PageError("The page did not load in time. Check that it is live.");
};

const ask = (async (opts: { prompt: string }) => {
  prompts.push(opts.prompt);
  return setup;
}) as never;

beforeEach(() => {
  reads = [];
  prompts = [];
});

describe("quickStart", () => {
  it("reads the product page and gives Claude its text", async () => {
    const out = await quickStart("ws", { link: "https://fylla.io", notes: "" }, TODAY, { read, ask });
    expect(reads).toEqual(["https://fylla.io"]);
    expect(prompts[0]).toContain("Fylla turns any PDF into a smart form.");
    expect(out.link).toBe("https://fylla.io");
  });

  it("ticks only tools that are ready, and the ready focus tools when Claude picked none of them", async () => {
    const pick = await quickStart("ws", { link: "https://fylla.io", notes: "", ready: ["x", "gmail"] }, TODAY, { read, ask });
    expect(pick.channels).toEqual(["x"]);
    const none = await quickStart("ws", { link: "https://fylla.io", notes: "", ready: ["gmail", "reddit", "slack"] }, TODAY, { read, ask });
    expect(none.channels).toEqual(["gmail", "reddit"]);
  });

  it("adds https:// to a bare link", async () => {
    await quickStart("ws", { link: "fylla.io", notes: "" }, TODAY, { read, ask });
    expect(reads).toEqual(["https://fylla.io"]);
  });

  it("explains when the page cannot be read and there is no note", async () => {
    const run = quickStart("ws", { link: "https://fylla.io", notes: "" }, TODAY, { read: failingRead, ask });
    await expect(run).rejects.toBeInstanceOf(QuickStartError);
    await expect(run).rejects.toThrow(/couldn't read/);
    await expect(run).rejects.toThrow(/a sentence or two/);
    expect(prompts).toHaveLength(0);
  });

  it("fills from the note when the page cannot be read", async () => {
    const notes = "Launching our iOS app for indie musicians on the 20th";
    await quickStart("ws", { link: "https://fylla.io", notes }, TODAY, { read: failingRead, ask });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain(notes);
  });

  it("asks for a link or a note when both are empty", async () => {
    const run = quickStart("ws", { link: " ", notes: "" }, TODAY, { read, ask });
    await expect(run).rejects.toBeInstanceOf(QuickStartError);
    expect(reads).toHaveLength(0);
    expect(prompts).toHaveLength(0);
  });
});

describe("readSetup", () => {
  const read2 = {
    summary: "Fylla turns PDFs into smart forms for operations teams.",
    whatItDoes: "Turns any PDF into a smart form.",
    whoItsFor: "Operations teams.",
    features: ["PDF import", "Smart fields"],
    pricing: "",
    callToAction: "Start free",
    gaps: ["What stays free after the trial", "Which platforms it runs on"],
  };
  const askSetup = (async (opts: { prompt: string }) => {
    prompts.push(opts.prompt);
    return { ...setup, goal: "300 signups in the first week", goalTarget: null, ...read2 };
  }) as never;

  it("returns the setup and the page brief from one Claude call", async () => {
    const out = await readSetup("ws", { link: "fylla.io", notes: "", situation: "Launching something new", type: null, date: null }, TODAY, { read, ask: askSetup });
    expect(prompts).toHaveLength(1);
    expect(out.brief?.gaps).toEqual(read2.gaps);
    expect(out.brief?.url).toBe("https://fylla.io");
    expect(out.setup.link).toBe("https://fylla.io");
    expect(out.setup.goalTarget).toBe(300);
  });

  it("gives Claude the whole page, so prices near the bottom are read", async () => {
    // Pricing usually sits below the features. On a real product page the first price came after 7,700 characters.
    const text = `${"Wake up on the first alarm.\n".repeat(280)}Pro is $24.99 / year\n${"Questions and answers.\n".repeat(300)}`;
    const longRead = async (link: string): Promise<Page> => ({ url: link, title: "Fylla", description: "", text });
    await readSetup("ws", { link: "https://fylla.io", notes: "", situation: "", type: null, date: null }, TODAY, { read: longRead, ask: askSetup });
    expect(text.indexOf("$24.99")).toBeGreaterThan(7_700);
    expect(prompts[0]).toContain("Pro is $24.99 / year");
  });

  it("keeps the picked type and date", async () => {
    const out = await readSetup("ws", { link: "https://fylla.io", notes: "", situation: "Relaunching a live product", type: "relaunch", date: "2027-01-15" }, TODAY, {
      read,
      ask: askSetup,
    });
    expect(out.setup.type).toBe("relaunch");
    expect(out.setup.launchDate).toBe("2027-01-15");
  });

  it("fills from the user's words when the page cannot be read", async () => {
    const notes = "Relaunching our habit app with a new AI coach";
    const out = await readSetup("ws", { link: "https://fylla.io", notes, situation: "Relaunching a live product", type: "relaunch", date: null }, TODAY, {
      read: failingRead,
      ask: askSetup,
    });
    expect(out.brief).toBeNull();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain(notes);
    expect(prompts[0]).toContain("Relaunching a live product");
  });

  it("explains when the page cannot be read and there are no words", async () => {
    const run = readSetup("ws", { link: "https://fylla.io", notes: "", situation: "Getting more users", type: "growth", date: null }, TODAY, { read: failingRead, ask: askSetup });
    await expect(run).rejects.toBeInstanceOf(QuickStartError);
    expect(prompts).toHaveLength(0);
  });
});
