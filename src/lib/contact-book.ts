import { and, asc, eq, inArray } from "drizzle-orm";
import { isEmail } from "./integrations/google";
import { parseCsv } from "./csv";
import type { Db } from "./db";
import { contacts, type ContactRow } from "./db/schema";
import { newId } from "./ids";
import type { Contact } from "./types";

/** The workspace contact book: groups, notes, and the do not contact list. */

export async function listContacts(db: Db, workspaceId: string): Promise<ContactRow[]> {
  return db.select().from(contacts).where(eq(contacts.workspaceId, workspaceId)).orderBy(asc(contacts.name));
}

export function allGroups(rows: ContactRow[]): string[] {
  return [...new Set(rows.flatMap((r) => r.groups))].sort((a, b) => a.localeCompare(b));
}

export function cleanGroups(input: string | string[]): string[] {
  const list = Array.isArray(input) ? input : input.split(/[,;|]/);
  return [...new Set(list.map((g) => g.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean))].slice(0, 10);
}

/** Contacts in any of the given groups, without anyone on the do not contact list. */
export async function contactsInGroups(db: Db, workspaceId: string, groups: string[]): Promise<Contact[]> {
  if (groups.length === 0) return [];
  const rows = await listContacts(db, workspaceId);
  return rows
    .filter((r) => !r.doNotContact && r.groups.some((g) => groups.includes(g)))
    .map((r) => ({ name: r.name, email: r.email, company: r.company || undefined, note: r.note || undefined }));
}

export type ImportResult = { added: number; updated: number; skipped: string[] };

/**
 * Imports contacts from CSV. The first row can be a header with any of:
 * name, email, company, note, groups. Without a header, columns are name, email, company, note, groups.
 */
export async function importContacts(db: Db, workspaceId: string, csv: string, extraGroups: string[] = []): Promise<ImportResult> {
  const rows = parseCsv(csv);
  if (rows.length === 0) return { added: 0, updated: 0, skipped: [] };

  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const hasHeader = header.some((h) => ["email", "e-mail", "email address"].includes(h));
  const col = (names: string[], fallback: number) => {
    if (!hasHeader) return fallback;
    const i = header.findIndex((h) => names.includes(h));
    return i;
  };
  const iName = col(["name", "full name", "first name"], 0);
  const iEmail = col(["email", "e-mail", "email address"], 1);
  const iCompany = col(["company", "organization", "organisation"], 2);
  const iNote = col(["note", "notes"], 3);
  const iGroups = col(["groups", "group", "tags", "list"], 4);

  const existing = new Map((await listContacts(db, workspaceId)).map((c) => [c.email, c]));
  const result: ImportResult = { added: 0, updated: 0, skipped: [] };

  for (const r of hasHeader ? rows.slice(1) : rows) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const email = get(iEmail).toLowerCase();
    if (!isEmail(email)) {
      result.skipped.push(r.join(", ").slice(0, 80));
      continue;
    }
    const name = (get(iName) || email.split("@")[0]!).slice(0, 120);
    const groups = cleanGroups([...cleanGroups(get(iGroups)), ...extraGroups]);
    const found = existing.get(email);
    if (found) {
      await db
        .update(contacts)
        .set({
          name,
          company: get(iCompany) || found.company,
          note: get(iNote) || found.note,
          groups: cleanGroups([...found.groups, ...groups]),
        })
        .where(eq(contacts.id, found.id));
      result.updated++;
    } else {
      const row: ContactRow = {
        id: newId("ctc"),
        workspaceId,
        name,
        email,
        company: get(iCompany).slice(0, 120),
        note: get(iNote).slice(0, 500),
        groups,
        doNotContact: false,
        createdAt: new Date(),
      };
      await db.insert(contacts).values(row);
      existing.set(email, row);
      result.added++;
    }
    if (result.added + result.updated >= 5000) break;
  }
  return result;
}

export async function updateContact(
  db: Db,
  workspaceId: string,
  id: string,
  patch: Partial<Pick<ContactRow, "name" | "company" | "note" | "groups" | "doNotContact">>,
): Promise<void> {
  await db.update(contacts).set(patch).where(and(eq(contacts.id, id), eq(contacts.workspaceId, workspaceId)));
}

export async function deleteContacts(db: Db, workspaceId: string, ids: string[]): Promise<void> {
  if (ids.length) await db.delete(contacts).where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, ids)));
}
