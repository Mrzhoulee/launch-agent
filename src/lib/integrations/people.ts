import type { prospects } from "../db/schema";
import { localDate } from "../time";
import { isEmail, type GoogleSecrets } from "./google";
import { requestJson, ToolError } from "./http";

/** Where the people from Sales can go: HubSpot, Airtable and Google Sheets. */

export const PEOPLE_TOOLS = ["hubspot", "airtable", "google_sheets"] as const;
export type PeopleTool = (typeof PEOPLE_TOOLS)[number];

type Person = typeof prospects.$inferSelect;

// HubSpot

const HUBSPOT = "https://api.hubapi.com/crm/objects/2026-03/contacts";

export type HubSpotSecrets = { token: string };

export async function hubspotCheck(s: HubSpotSecrets): Promise<void> {
  await requestJson("HubSpot", `${HUBSPOT}?limit=1`, { headers: { authorization: `Bearer ${s.token}` } });
}

/** Adds everyone with an email as a contact, or updates the contact with that email. */
export async function hubspotUpsert(s: HubSpotSecrets, people: Person[]): Promise<{ sent: number; noEmail: number; failed: number; problem: string | null }> {
  const byEmail = new Map<string, Person>();
  let noEmail = 0;
  for (const p of people) {
    const email = p.email.trim().toLowerCase();
    if (isEmail(email)) byEmail.set(email, p);
    else noEmail++;
  }
  const all = [...byEmail];
  const out = { sent: 0, noEmail, failed: 0, problem: null as string | null };
  for (let i = 0; i < all.length; i += 100) {
    const batch = all.slice(i, i + 100);
    const res = await requestJson<{ results?: unknown[]; numErrors?: number; errors?: Array<{ message?: string }> }>("HubSpot", `${HUBSPOT}/batch/upsert`, {
      headers: { authorization: `Bearer ${s.token}` },
      body: {
        // The trace id has HubSpot report one bad contact by itself instead of refusing the whole batch.
        inputs: batch.map(([email, p]) => ({ id: email, idProperty: "email", objectWriteTraceId: p.id, properties: hubspotProperties(email, p) })),
      },
    });
    out.sent += res.results?.length ?? 0;
    out.failed += res.numErrors ?? 0;
    out.problem ??= res.errors?.[0]?.message ?? null;
  }
  return out;
}

/** Only what Ignita knows. An empty value would wipe what someone typed in HubSpot. */
function hubspotProperties(email: string, p: Person): Record<string, string> {
  const [first = "", ...rest] = p.name.trim().split(/\s+/);
  const values = { email, firstname: first, lastname: rest.join(" "), website: p.link };
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v));
}

const STAGE: Record<string, string> = { draft: "To send", sent: "Waiting", replied: "Replied", call: "Call", won: "Customer", lost: "Closed" };

/** One person as the columns Airtable and Google Sheets show. */
function columns(p: Person, products: Map<string, string>, timezone: string) {
  const day = (d: Date | null) => (d ? localDate(d, timezone) : "");
  return {
    Name: p.name,
    Email: p.email,
    Link: p.link,
    Product: p.launchId ? (products.get(p.launchId) ?? "") : "",
    Type: p.kind === "creator" ? "Creator" : "Buyer",
    Where: p.channel,
    Stage: STAGE[p.stage] ?? p.stage,
    "First message sent": day(p.sentAt),
    "Follow ups sent": p.followUpsSent,
    Replied: day(p.repliedAt),
    Notes: p.notes.slice(0, 2000),
  };
}

// Airtable

const AIRTABLE = "https://api.airtable.com/v0";
const AIRTABLE_TABLE = "Ignita people";
const AIRTABLE_KEY = "Ignita ID";

export type AirtableSecrets = { token: string; base: string; tableId: string };

/** The base's id, from its link or the id itself. */
export function airtableBaseId(link: string): string | null {
  return link.trim().match(/(?:^|airtable\.com\/)(app[A-Za-z0-9]{14})(?:[/?#]|$)/)?.[1] ?? null;
}

/** Finds Ignita's table in the base, or adds it. */
export async function airtableTable(s: Omit<AirtableSecrets, "tableId">): Promise<string> {
  const url = `${AIRTABLE}/meta/bases/${s.base}/tables`;
  const headers = { authorization: `Bearer ${s.token}` };
  const { tables } = await requestJson<{ tables: Array<{ id: string; name: string }> }>("Airtable", url, { headers });
  const found = tables.find((t) => t.name === AIRTABLE_TABLE);
  if (found) return found.id;
  const text = (name: string, type = "singleLineText") => ({ name, type });
  const made = await requestJson<{ id?: string }>("Airtable", url, {
    headers,
    body: {
      name: AIRTABLE_TABLE,
      description: "Filled by Ignita from Sales. Add your own columns if you like, and keep these.",
      fields: [
        text("Name"),
        text("Email", "email"),
        text("Link", "url"),
        text("Product"),
        text("Type"),
        text("Where"),
        text("Stage"),
        text("First message sent"),
        { name: "Follow ups sent", type: "number", options: { precision: 0 } },
        text("Replied"),
        text("Notes", "multilineText"),
        text(AIRTABLE_KEY),
      ],
    },
  });
  if (!made?.id) throw new ToolError("Airtable did not return the new table.");
  return made.id;
}

/** Adds or updates people, ten at a time, slow enough for Airtable's limit of 5 calls a second. */
export async function airtableUpsert(
  s: AirtableSecrets,
  people: Person[],
  products: Map<string, string>,
  timezone: string,
  pauseMs = 220,
): Promise<{ added: number; updated: number }> {
  const out = { added: 0, updated: 0 };
  for (let i = 0; i < people.length; i += 10) {
    if (i) await new Promise((r) => setTimeout(r, pauseMs));
    const res = await requestJson<{ createdRecords?: string[]; updatedRecords?: string[] }>("Airtable", `${AIRTABLE}/${s.base}/${s.tableId}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${s.token}` },
      body: {
        performUpsert: { fieldsToMergeOn: [AIRTABLE_KEY] },
        records: people.slice(i, i + 10).map((p) => ({
          // Empty cells are sent as null, which is how Airtable clears one.
          fields: { ...Object.fromEntries(Object.entries(columns(p, products, timezone)).map(([k, v]) => [k, v === "" ? null : v])), [AIRTABLE_KEY]: p.id },
        })),
      },
    });
    out.added += res.createdRecords?.length ?? 0;
    out.updated += res.updatedRecords?.length ?? 0;
  }
  return out;
}

// Google Sheets

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const TAB = "People";

export type SheetsSecrets = GoogleSecrets & { spreadsheetId: string; url: string; email: string | null };

export async function sheetsCreate(token: string): Promise<{ spreadsheetId: string; url: string }> {
  const res = await requestJson<{ spreadsheetId?: string; spreadsheetUrl?: string }>("Google Sheets", SHEETS, {
    headers: { authorization: `Bearer ${token}` },
    body: { properties: { title: "Ignita people" }, sheets: [{ properties: { title: TAB, gridProperties: { frozenRowCount: 1 } } }] },
  });
  if (!res.spreadsheetId) throw new ToolError("Google Sheets did not return the new sheet.");
  return { spreadsheetId: res.spreadsheetId, url: res.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${res.spreadsheetId}/edit` };
}

const HEADER = ["Name", "Email", "Link", "Product", "Type", "Where", "Stage", "First message sent", "Follow ups sent", "Replied", "Notes"];

export function peopleRows(people: Person[], products: Map<string, string>, timezone: string): (string | number)[][] {
  return [HEADER, ...people.map((p) => Object.values(columns(p, products, timezone)))];
}

/** Rewrites Ignita's columns in the sheet. Throws a 404 ToolError when the sheet was deleted. */
export async function sheetsWrite(token: string, spreadsheetId: string, rows: (string | number)[][]): Promise<void> {
  const headers = { authorization: `Bearer ${token}` };
  const last = String.fromCharCode(64 + HEADER.length);
  const range = (r: string) => encodeURIComponent(`${TAB}!${r}`);
  const clear = () => requestJson("Google Sheets", `${SHEETS}/${spreadsheetId}/values/${range(`A:${last}`)}:clear`, { method: "POST", headers });
  try {
    await clear();
  } catch (err) {
    // The tab was renamed or removed, so it is added back.
    if (!(err instanceof ToolError) || err.status !== 400) throw err;
    await requestJson("Google Sheets", `${SHEETS}/${spreadsheetId}:batchUpdate`, { headers, body: { requests: [{ addSheet: { properties: { title: TAB } } }] } });
  }
  // RAW keeps every value as typed, so nothing a stranger wrote can run as a formula.
  await requestJson("Google Sheets", `${SHEETS}/${spreadsheetId}/values/${range("A1")}?valueInputOption=RAW`, {
    method: "PUT",
    headers,
    body: { majorDimension: "ROWS", values: rows },
  });
}
