import { and, eq, inArray } from "drizzle-orm";
import { mapText } from "./agent/drafter";
import type { Db } from "./db";
import { actions, prospects } from "./db/schema";

const YOUR_NAME = /\[your name\]/gi;

/** The first word of a name, when it looks like a name a person would sign with: letters only, no handles like zhoulee1956. */
export function signOffName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0] ?? "";
  return /^\p{L}[\p{L}'’-]+$/u.test(first) ? first.slice(0, 80) : "";
}

/** Puts the sender's name wherever drafts still say [Your name]: waiting Queue items and unsent Sales messages. */
export async function fillSenderName(db: Db, workspaceId: string, senderName: string): Promise<{ drafts: number; sales: number }> {
  const name = senderName.trim();
  if (!name) return { drafts: 0, sales: 0 };
  const fill = (s: string) => s.replace(YOUR_NAME, name);

  let drafts = 0;
  const waiting = await db
    .select({ id: actions.id, payload: actions.payload })
    .from(actions)
    .where(and(eq(actions.workspaceId, workspaceId), inArray(actions.status, ["pending", "approved"])));
  for (const a of waiting) {
    const payload = mapText(a.payload, fill);
    if (JSON.stringify(payload) === JSON.stringify(a.payload)) continue;
    await db.update(actions).set({ payload }).where(eq(actions.id, a.id));
    drafts++;
  }

  let sales = 0;
  const unsent = await db
    .select({ id: prospects.id, subject: prospects.subject, message: prospects.message, followUps: prospects.followUps })
    .from(prospects)
    .where(and(eq(prospects.workspaceId, workspaceId), eq(prospects.stage, "draft")));
  for (const p of unsent) {
    const next = { subject: fill(p.subject), message: fill(p.message), followUps: p.followUps.map(fill) };
    if (next.subject === p.subject && next.message === p.message && next.followUps.every((f, i) => f === p.followUps[i])) continue;
    await db.update(prospects).set(next).where(eq(prospects.id, p.id));
    sales++;
  }
  return { drafts, sales };
}
