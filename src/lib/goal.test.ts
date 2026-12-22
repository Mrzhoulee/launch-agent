import { describe, expect, it } from "vitest";
import { goalNumber } from "./goal";

describe("goalNumber", () => {
  it("reads the number in a goal", () => {
    expect(goalNumber("300 signups")).toBe(300);
  });

  it("reads numbers with commas", () => {
    expect(goalNumber("1,000 downloads in week one")).toBe(1000);
  });

  it("reads a k as thousands", () => {
    expect(goalNumber("5k visitors")).toBe(5000);
  });

  it("is empty when the goal has no number", () => {
    expect(goalNumber("more signups")).toBeNull();
  });
});
