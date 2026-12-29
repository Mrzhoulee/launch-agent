import { describe, expect, it } from "vitest";
import { MAX_BRIEF, splitWhy, withWhy } from "./brief";

describe("why a task helps, kept in its brief", () => {
  it("goes in and comes out again", () => {
    const text = withWhy("Tell coaches how the booking page works.", "Coaches in your contacts see it and book a call.");
    expect(splitWhy(text)).toEqual({ brief: "Tell coaches how the booking page works.", why: "Coaches in your contacts see it and book a call." });
  });

  it("leaves a brief without a reason alone", () => {
    expect(withWhy(" Write a post. ", undefined)).toBe("Write a post.");
    expect(splitWhy("Write a post.")).toEqual({ brief: "Write a post.", why: "" });
  });

  it("keeps the reason when the brief is long", () => {
    const text = withWhy("a".repeat(3000), "It reaches the people who asked.");
    expect(text.length).toBeLessThanOrEqual(MAX_BRIEF);
    expect(splitWhy(text).why).toBe("It reaches the people who asked.");
  });
});
