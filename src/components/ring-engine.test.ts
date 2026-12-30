import { describe, expect, it } from "vitest";
import { nightGone } from "./coil";
import { between, LOOKS, mixPose, resolve, sunOn } from "./ring-engine";

const H = 900;
const page = [
  { name: "hero", top: 0, height: 900 },
  { name: "night", top: 900, height: 2250 },
  { name: "dawn", top: 3150, height: 0 },
  { name: "footer", top: 3150, height: 900 },
];
const at = (scroll: number) => between(page.map((s) => ({ ...s, top: s.top - scroll })), H)!;

describe("which pose the coil takes as the page scrolls", () => {
  it("holds a section's pose while it is centred", () => {
    expect(at(0)).toMatchObject({ a: { name: "hero" }, f: 0 });
  });

  it("holds a tall section's pose for as long as it fills the window", () => {
    expect(at(900)).toMatchObject({ a: { name: "night" }, f: 0 });
    expect(at(2250)).toMatchObject({ a: { name: "night" }, f: 0 });
  });

  it("is halfway at the middle of the way to the next section", () => {
    const { a, b, f } = at(450);
    expect([a.name, b.name]).toEqual(["hero", "night"]);
    expect(f).toBeCloseTo(0.5, 6);
  });

  it("reaches the sunrise when the horizon is in the middle of the window", () => {
    // The night lets go at a scroll of 2250, with the horizon at the bottom. It is in the middle at 2700.
    expect(at(2475).f).toBeCloseTo(0.5, 6);
    expect(at(2699)).toMatchObject({ b: { name: "dawn" }, f: 1 });
    expect(at(2700)).toMatchObject({ a: { name: "dawn" }, f: 0 });
  });

  it("keeps the last pose past the end, and has none without sections", () => {
    expect(at(9000)).toMatchObject({ a: { name: "footer" }, b: { name: "footer" }, f: 0 });
    expect(between([], H)).toBeNull();
  });
});

describe("a pose on the page", () => {
  it("mixes every number", () => {
    const mid = mixPose(LOOKS.hero, LOOKS.approve, 0.5);
    for (const k of Object.keys(LOOKS.hero) as Array<keyof typeof LOOKS.hero>) expect(mid[k]).toBeCloseTo((LOOKS.hero[k] + LOOKS.approve[k]) / 2, 6);
  });

  it("puts a ring on the middle of its place, and runs a straight coil past both ends of it", () => {
    const box = { left: 100, top: 200, width: 400, height: 300 };
    expect(resolve(LOOKS.tools, 1440, H, box)).toMatchObject({ x: 300, y: 350, size: 150 * (LOOKS.tools.size / 0.36) });
    const line = resolve(LOOKS.hero, 1440, H, { left: 0, top: 400, width: 1440, height: 180 });
    expect(line.span * line.size).toBeGreaterThan(1440);
    expect(line.loop * line.size).toBeCloseTo(90, 6);
  });

  it("falls back to a share of the window without a place", () => {
    expect(resolve(LOOKS.night, 1440, H)).toMatchObject({ x: 720, y: 450, size: 360 });
  });
});

describe("the night and the sun", () => {
  it("runs from 10 PM to 10 AM while the night is on screen", () => {
    expect(nightGone(200, 2250, H)).toBe(0);
    expect(nightGone(0, 2250, H)).toBe(0);
    expect(nightGone(-1350, 2250, H)).toBe(1);
  });

  it("brings the sun up with the horizon", () => {
    expect(sunOn(H, 1440, H).up).toBe(0);
    expect(sunOn(H * 0.8, 1440, H).up).toBeGreaterThan(0.5);
    expect(sunOn(H * 0.5, 1440, H).up).toBe(1);
  });
});
