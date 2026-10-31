import { isEmail } from "./integrations/google";
import type { Contact } from "./types";

/**
 * Parses one contact per line. Accepts "Name, email", "Name <email>" or a bare email.
 * Returns the contacts plus the lines that could not be read.
 */
export function parseContacts(text: string): { contacts: Contact[]; invalid: string[] } {
  const contacts: Contact[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let name = "";
    let email = "";
    const angle = line.match(/^(.*)<([^>]+)>\s*$/);
    if (angle) {
      name = angle[1]!.replace(/[",]/g, " ").trim();
      email = angle[2]!.trim();
    } else {
      const parts = line.split(/[,;\t]/).map((p) => p.trim()).filter(Boolean);
      const found = parts.find(isEmail);
      if (found) {
        email = found;
        name = parts.filter((p) => p !== found).join(" ");
      }
    }
    if (!email || !isEmail(email)) {
      invalid.push(line);
      continue;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    contacts.push({ name: name || email.split("@")[0]!, email });
  }
  return { contacts, invalid };
}

export function contactsToText(contacts: Contact[]): string {
  return contacts.map((c) => `${c.name}, ${c.email}`).join("\n");
}

export function firstName(contact: Contact): string {
  return contact.name.split(/\s+/)[0] || contact.name;
}
