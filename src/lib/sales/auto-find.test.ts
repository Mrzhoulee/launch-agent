import { describe, expect, it } from "vitest";
import type { askStructured } from "../agent/claude";
import { addFound, channelFor, cleanName, findPeople, type FoundPerson } from "./auto-find";
import type { NewProspect } from "./index";

const launch = { name: "CONNEX", product: "Ship overseas orders from one place", audience: "Thai online sellers", productBrief: null };
const person = (name: string, link: string, email = ""): FoundPerson => ({ name, link, where: "Web", why: `${name} sells Thai snacks online and ships to Japan.`, email });

describe("finding people for a launch", () => {
  it("keeps real links once, skips people already in Sales, and stops at 10", async () => {
    let sent: { system: string; prompt: string; webSearch?: { maxUses: number } } | null = null;
    const many = Array.from({ length: 12 }, (_, i) => person(`Shop ${i}`, `https://shop${i}.example.com`));
    const ask = (async (o: { system: string; prompt: string; webSearch?: { maxUses: number } }) => {
      sent = o;
      return {
        people: [
          person("Known", "https://known.example.com/"),
          person("Bad", "javascript:alert(1)"),
          person("Twice", "https://twice.example.com"),
          person("Twice again", "https://twice.example.com/"),
          person("Mai", "https://mai.example.com", "Hello@Mai.example.com"),
          person("Odd", "https://odd.example.com", "call us"),
          ...many,
        ],
      };
    }) as unknown as typeof askStructured;

    const out = await findPeople({ id: "ws_find" }, launch, ["https://known.example.com"], ask);

    expect(out.map((p) => p.name)).toEqual(["Twice", "Mai", "Odd", ...many.slice(0, 7).map((p) => p.name)]);
    expect(out.find((p) => p.name === "Mai")?.email).toBe("hello@mai.example.com");
    expect(out.find((p) => p.name === "Odd")?.email).toBe("");
    expect(sent!.webSearch).toEqual({ maxUses: 8 });
    expect(sent!.prompt).toContain("Thai online sellers");
    expect(sent!.system).toMatch(/Never invent/);
  });

  it("keeps names short and drops descriptions written in the name", async () => {
    const ask = (async () => ({
      people: [
        person("Gabriele (co-founder of InTheClips)", "https://x.com/gabriele"),
        person("Author of the Indie Hackers post about 5 days of marketing and 0 signups (name not shown in result)", "https://www.indiehackers.com/post/abc"),
        person("Siam Silk Co.", "https://siamsilk.example.com"),
      ],
    })) as unknown as typeof askStructured;
    const out = await findPeople({ id: "ws_find" }, launch, [], ask);
    expect(out.map((p) => p.name)).toEqual(["Gabriele", "", "Siam Silk Co."]);
    expect(cleanName("Founder Studio")).toBe("Founder Studio");
    expect(cleanName("Someone who posted on r/SaaS")).toBe("");
  });

  it("picks how to reach each person", () => {
    expect(channelFor(person("A", "https://a.example.com", "a@a.example.com"))).toBe("email");
    expect(channelFor(person("B", "https://www.linkedin.com/in/dana"))).toBe("linkedin");
    expect(channelFor(person("C", "https://x.com/dana"))).toBe("x");
    expect(channelFor(person("D", "https://twitter.com/dana"))).toBe("x");
    expect(channelFor(person("E", "https://shopee.co.th/maishop"))).toBe("other");
  });

  it("adds each person through the add person flow and keeps going past a failure", async () => {
    const seen: NewProspect[] = [];
    const add = async (input: NewProspect) => {
      seen.push(input);
      if (input.name === "Broken") throw new Error("could not add");
    };
    const people = [person("Dana", "https://www.linkedin.com/in/dana"), person("Broken", "https://broken.example.com"), person("Mai", "https://mai.example.com", "hello@mai.example.com")];

    const res = await addFound("lch_1", people, add);

    expect(res).toEqual({ added: 2, failed: 1 });
    expect(seen[0]).toEqual({ launchId: "lch_1", name: "Dana", email: "", link: "https://www.linkedin.com/in/dana", channel: "linkedin", notes: "Dana sells Thai snacks online and ships to Japan. Found on Web." });
    expect(seen[2]!.channel).toBe("email");
  });
});
