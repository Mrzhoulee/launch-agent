import { and, asc, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db";
import { workspaces } from "./db/schema";
import { logActivity } from "./store";

/** Free Claude actions for the first founders to sign up. Set spots to 0 to end it early. */
export const EARLY_OFFER = { actions: 100, spots: 50 } as const;

export async function earlySpotsLeft(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(workspaces).where(isNotNull(workspaces.earlyOfferAt));
  return Math.max(0, EARLY_OFFER.spots - (row?.n ?? 0));
}

/**
 * Gives a new workspace the early offer while spots are left. Returns whether it got one.
 * The count is checked inside the update, so two people signing up at once cannot take the same last spot.
 * These actions are separate from invites and do not use up the invite bonus cap.
 */
export async function claimEarlyOffer(db: Db, workspaceId: string, now = new Date()): Promise<boolean> {
  const taken = sql`(select count(*) from workspaces as w where w.early_offer_at is not null)`;
  const [row] = await db
    .update(workspaces)
    .set({ earlyOfferAt: now, bonusActions: sql`${workspaces.bonusActions} + ${EARLY_OFFER.actions}` })
    .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.earlyOfferAt), sql`${taken} < ${EARLY_OFFER.spots}`))
    .returning({ id: workspaces.id });
  if (!row) return false;
  await logActivity(db, { workspaceId, level: "success", message: `You are one of the first ${EARLY_OFFER.spots} founders. ${EARLY_OFFER.actions} free Claude actions added.`, at: now });
  return true;
}

/**
 * Gives the offer to everyone who should have had it at signup: founders who joined before it started,
 * and anyone whose signup could not save it. The first to join go first, for as long as spots are left.
 * Returns how many got it. Safe to run again and again, because each workspace gets it once.
 */
export async function giveMissedEarlyOffers(db: Db, now = new Date()): Promise<number> {
  const spots = await earlySpotsLeft(db);
  if (spots === 0) return 0;
  const missed = await db.select({ id: workspaces.id }).from(workspaces).where(isNull(workspaces.earlyOfferAt)).orderBy(asc(workspaces.createdAt)).limit(spots);
  let given = 0;
  for (const { id } of missed) if (await claimEarlyOffer(db, id, now)) given++;
  return given;
}
