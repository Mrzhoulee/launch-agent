import { describe, expect, it } from "vitest";
import { callCost, usd } from "./claude-cost";

const tokens = (input: number, output: number, more: { cacheRead?: number; cacheWrite?: number; searches?: number } = {}) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: more.cacheRead ?? 0,
  cache_creation_input_tokens: more.cacheWrite ?? 0,
  server_tool_use: { web_search_requests: more.searches ?? 0 },
});

describe("what a Claude call costs", () => {
  it("uses the model's own prices, in millionths of a dollar", () => {
    // Opus 5.5 and 5.6: $4 in and $20 out per million tokens.
    expect(callCost("claude-opus-5-5", [tokens(1_000_000, 100_000)])).toBe(6_000_000);
    expect(callCost("claude-opus-5-6", [tokens(50_000, 15_000)])).toBe(500_000);
    // Anthropic's own example with 40,000 of the 50,000 tokens read from the cache: $0.04 + $0.008 + $0.30.
    expect(callCost("claude-opus-5-6", [tokens(10_000, 15_000, { cacheRead: 40_000 })])).toBe(348_000);
    expect(callCost("claude-haiku-5-5", [tokens(10_000, 1_000)])).toBe(1_500);
  });

  it("charges Haiku 5.5 more once one prompt is over 100,000 tokens, cache included", () => {
    expect(callCost("claude-haiku-5-5", [tokens(100_000, 1_000)])).toBe(10_500);
    expect(callCost("claude-haiku-5-5", [tokens(60_000, 1_000, { cacheRead: 50_000 })])).toBe(35_000);
    // Each request is priced on its own, so two of 60,000 stay at the lower price.
    expect(callCost("claude-haiku-5-5", [tokens(60_000, 0), tokens(60_000, 0)])).toBe(12_000);
  });

  it("adds a cent for each web search", () => {
    expect(callCost("claude-opus-5-5", [tokens(0, 0, { searches: 3 })])).toBe(30_000);
  });

  it("knows dated model names, and never guesses the price of a model it does not know", () => {
    expect(callCost("claude-haiku-4-5-20251001", [tokens(1_000_000, 0)])).toBe(1_000_000);
    expect(callCost("claude-opus-5-7", [tokens(1_000_000, 0)])).toBeNull();
    expect(callCost("some-other-model", [tokens(1, 1)])).toBeNull();
  });

  it("treats a reply without usage as free instead of failing", () => {
    expect(callCost("claude-opus-5-5", [undefined])).toBe(0);
  });
});

describe("showing dollars", () => {
  it("keeps small amounts readable", () => {
    expect(usd(0)).toBe("$0.00");
    expect(usd(1_500)).toBe("under $0.01");
    expect(usd(348_000)).toBe("$0.35");
    expect(usd(1_234_560_000)).toBe("$1,234.56");
  });
});
