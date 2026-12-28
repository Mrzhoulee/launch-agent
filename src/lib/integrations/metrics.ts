import type { GoogleSecrets } from "./google";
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

// Google Analytics

export type AnalyticsProperty = { id: string; name: string };
export type AnalyticsSecrets = GoogleSecrets & { property: string; propertyName: string };

/** The Google Analytics properties this account can read, like { id: "properties/123", name: "ignita.dev" }. */
export async function analyticsProperties(token: string): Promise<AnalyticsProperty[]> {
  const res = await requestJson<{ accountSummaries?: Array<{ propertySummaries?: Array<{ property: string; displayName?: string }> }> }>(
    "Google Analytics",
    "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200",
    { headers: { authorization: `Bearer ${token}` } },
  );
  return (res.accountSummaries ?? [])
    .flatMap((a) => a.propertySummaries ?? [])
    .filter((p) => /^properties\/\d+$/.test(p.property))
    .map((p) => ({ id: p.property, name: p.displayName || p.property }));
}

/** Different people who visited between two dates, inclusive. */
export async function analyticsVisitors(token: string, property: string, from: string, to: string): Promise<number> {
  const res = await requestJson<{ rows?: Array<{ metricValues?: Array<{ value?: string }> }> }>(
    "Google Analytics",
    `https://analyticsdata.googleapis.com/v1beta/${property}:runReport`,
    { headers: { authorization: `Bearer ${token}` }, body: { dateRanges: [{ startDate: from, endDate: to }], metrics: [{ name: "activeUsers" }] } },
  );
  // No visits comes back as no rows.
  const value = Number(res.rows?.[0]?.metricValues?.[0]?.value ?? 0);
  if (!Number.isFinite(value)) throw new ToolError("Google Analytics returned no visitor count.");
  return value;
}

// Calendly

export type CalendlySecrets = { token: string; user: string };

export async function calendlyMe(token: string): Promise<{ user: string; name: string }> {
  const res = await requestJson<{ resource?: { uri?: string; name?: string } }>("Calendly", "https://api.calendly.com/users/me", {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.resource?.uri) throw new ToolError("Calendly did not say whose account this is.");
  return { user: res.resource.uri, name: res.resource.name ?? "Calendly" };
}

/** Meetings booked since an instant that were not cancelled. Counts up to 2,000. */
export async function calendlyBooked(s: CalendlySecrets, since: Date): Promise<number> {
  let count = 0;
  let page: string | null = null;
  for (let i = 0; i < 20; i++) {
    // Calendly cannot filter by booking date. A meeting booked since then also starts after it, so this covers all of them.
    const params = new URLSearchParams({ user: s.user, status: "active", min_start_time: since.toISOString(), count: "100" });
    if (page) params.set("page_token", page);
    const res: { collection?: Array<{ created_at: string }>; pagination?: { next_page_token?: string | null } } = await requestJson(
      "Calendly",
      `https://api.calendly.com/scheduled_events?${params}`,
      { headers: { authorization: `Bearer ${s.token}` } },
    );
    count += (res.collection ?? []).filter((e) => new Date(e.created_at) >= since).length;
    page = res.pagination?.next_page_token ?? null;
    if (!page) break;
  }
  return count;
}
