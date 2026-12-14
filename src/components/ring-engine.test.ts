import { describe, expect, it } from "vitest";
import { blendLooks, LOOKS } from "./ring-engine";

const page = [
  { name: "hero", top: 0, height: 900 },
  { name: "ring", top: 900, height: 1000 },
  { name: "footer", top: 1900, height: 900 },
];
const at = (scroll: number) => page.map((s) => ({ ...s, top: s.top - scroll }));

describe("the ring's look as the page scrolls", () => {
  it("holds a section's look while it is centred", () => {
    expect(blendLooks(at(0), 900)).toEqual(LOOKS.hero);
    expect(blendLooks(at(950), 900)).toEqual(LOOKS.ring);
  });

  it("blends halfway between two sections", () => {
    // Hero centre is at 450, ring centre at 1400: halfway is a scroll of 475.
    const mid = blendLooks(at(475), 900);
    LOOKS.hero.forEach((v, k) => expect(mid[k]).toBeCloseTo((v + (LOOKS.ring[k] ?? 0)) / 2, 6));
  });

  it("keeps the last look past the end, and ignores sections it does not know", () => {
    expect(blendLooks(at(3000), 900)).toEqual(LOOKS.footer);
    expect(blendLooks([{ name: "mystery", top: 0, height: 900 }], 900)).toEqual(LOOKS.hero);
  });
});
