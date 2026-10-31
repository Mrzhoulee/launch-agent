import { requestJson, ToolError } from "./http";

/** Result sources for the goal tracker. */

/** New Stripe customers created since an instant. Counts up to 2,000. */
export async function stripeNewCustomers(apiKey: string, since: Date): Promise<number> {
  let count = 0;
  let startingAfter: string | undefined;
  for (let page = 0; page < 20; page++) {
    const params = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(since.getTime() / 1000)) });
    if (startingAfter) params.set("starting_after", startingAfter);
    const res = await requestJson<{ data: Array<{ id: string }>; has_more: boolean }>(
      "Stripe",
      `https://api.stripe.com/v1/customers?${params}`,
      { headers: { authorization: `Bearer ${apiKey}` } },
    );
    count += res.data.length;
    if (!res.has_more || res.data.length === 0) break;
    startingAfter = res.data[res.data.length - 1]!.id;
  }
  return count;
}

/** Unique visitors between two local dates, inclusive. */
export async function plausibleVisitors(apiKey: string, siteId: string, from: string, to: string): Promise<number> {
  const res = await requestJson<{ results?: Array<{ metrics: number[] }> }>("Plausible", "https://plausible.io/api/v2/query", {
    headers: { authorization: `Bearer ${apiKey}` },
    body: { site_id: siteId, metrics: ["visitors"], date_range: [from, to] },
  });
  const value = res.results?.[0]?.metrics?.[0];
  if (typeof value !== "number") throw new ToolError("Plausible returned no visitor count.");
  return value;
}
