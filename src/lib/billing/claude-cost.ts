/**
 * What a Claude call costs, from Anthropic's list prices:
 * https://platform.claude.com/docs/en/about-claude/pricing (read on Dec 24, 2026).
 * Amounts are in millionths of a dollar. $4 per million tokens is 4 millionths per token.
 */

type Price = { input: number; cacheWrite: number; cacheRead: number; output: number };

/** The parts of the usage Anthropic returns with every reply that change the price. */
export type CallUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

const PRICES: Record<string, Price> = {
  "claude-opus-5-6": { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  "claude-opus-5-5": { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  "claude-opus-5": { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 },
  "claude-sonnet-5-6": { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  "claude-sonnet-5-5": { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  "claude-sonnet-5": { input: 2, cacheWrite: 2.5, cacheRead: 0.2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 },
  "claude-haiku-4-5": { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 },
};

/** Haiku 5.5 costs more for a request whose prompt is over 100,000 tokens, cache included. */
const LONG_PROMPT: Record<string, { over: number; price: Price }> = {
  "claude-haiku-5-5": { over: 100_000, price: { input: 0.5, cacheWrite: 0.625, cacheRead: 0.05, output: 2.5 } },
};

/** $10 per 1,000 searches. */
const WEB_SEARCH = 10_000;

/** The cost of one or more requests to the same model, or null when its price is not known. */
export function callCost(model: string, requests: Array<CallUsage | null | undefined>): number | null {
  const name = model.replace(/-\d{8}$/, "");
  const normal = PRICES[name];
  if (!normal) return null;
  let total = 0;
  for (const u of requests) {
    const input = u?.input_tokens ?? 0;
    const cacheWrite = u?.cache_creation_input_tokens ?? 0;
    const cacheRead = u?.cache_read_input_tokens ?? 0;
    const long = LONG_PROMPT[name];
    const price = long && input + cacheWrite + cacheRead > long.over ? long.price : normal;
    total +=
      input * price.input +
      cacheWrite * price.cacheWrite +
      cacheRead * price.cacheRead +
      (u?.output_tokens ?? 0) * price.output +
      (u?.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH;
  }
  return Math.round(total);
}

/** Millionths of a dollar as text. Anything under a cent says so instead of showing $0.00. */
export function usd(micros: number): string {
  if (micros > 0 && micros < 10_000) return "under $0.01";
  return (micros / 1_000_000).toLocaleString("en-US", { style: "currency", currency: "USD" });
}
