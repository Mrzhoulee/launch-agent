import { eq, isNotNull } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createInvite, signInWithGoogle, signUp } from "./accounts";
import { getDb, type Db } from "./db";
import { workspaces } from "./db/schema";
import { claimEarlyOffer, EARLY_OFFER, earlySpotsLeft, giveMissedEarlyOffers } from "./early-offer";
import { createWorkspace } from "./store";

let db: Db;
const bonus = async (id: string) => (await db.select().from(workspaces).where(eq(workspaces.id, id)))[0]!.bonusActions;
const person = (n: string) => ({ name: n, email: `${n}@offer.example`, company: n, password: "a long enough password", timezone: "UTC" });

beforeAll(async () => {
  db = await getDb();
});

describe("early founder offer", () => {
  it("gives new signups the actions once, with a password or with Google", async () => {
    const before = await earlySpotsLeft(db);
    const a = await signUp(db, person("ann"));
    const b = await signInWithGoogle(db, { email: "ben@offer.example", timezone: "UTC" });
    expect([await bonus(a.workspace.id), await bonus(b.workspace.id)]).toEqual([EARLY_OFFER.actions, EARLY_OFFER.actions]);
    expect(await earlySpotsLeft(db)).toBe(before - 2);
    await signInWithGoogle(db, { email: "ben@offer.example", timezone: "UTC" });
    expect(await claimEarlyOffer(db, a.workspace.id)).toBe(false);
    expect(await bonus(a.workspace.id)).toBe(EARLY_OFFER.actions);
    expect(await earlySpotsLeft(db)).toBe(before - 2);
  });

  it("does not use a spot when someone joins a team", async () => {
    const { user, workspace } = await signUp(db, person("cat"));
    const before = await earlySpotsLeft(db);
    await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, workspace.id));
    const token = await createInvite(db, workspace.id, user);
    await signUp(db, { ...person("dan"), inviteToken: token });
    expect(await earlySpotsLeft(db)).toBe(before);
  });

  it("reaches founders who joined before the offer, once", async () => {
    const early = await createWorkspace(db, { name: "joined before the offer" });
    await db.update(workspaces).set({ bonusActions: 5 }).where(eq(workspaces.id, early.id));
    const { workspace: has } = await signUp(db, person("fay"));
    const before = await earlySpotsLeft(db);
    expect(await giveMissedEarlyOffers(db)).toBe(1);
    expect([await bonus(early.id), await bonus(has.id)]).toEqual([5 + EARLY_OFFER.actions, EARLY_OFFER.actions]);
    expect(await earlySpotsLeft(db)).toBe(before - 1);
    expect(await giveMissedEarlyOffers(db)).toBe(0);
    expect(await bonus(early.id)).toBe(5 + EARLY_OFFER.actions);
  });

  it("stops at the last spot, even when people sign up together", async () => {
    const left = await earlySpotsLeft(db);
    const all = await Promise.all(Array.from({ length: left + 5 }, (_, i) => createWorkspace(db, { name: `w${i}` })));
    const got = await Promise.all(all.map((w) => claimEarlyOffer(db, w.id)));
    expect(got.filter(Boolean)).toHaveLength(left);
    expect(await earlySpotsLeft(db)).toBe(0);
    const late = await signUp(db, person("eve"));
    expect(await bonus(late.workspace.id)).toBe(0);
    expect(await giveMissedEarlyOffers(db)).toBe(0);
    expect(await bonus(late.workspace.id)).toBe(0);
  });

  it("gives the last spots to whoever joined first", async () => {
    // Two spots open up again. The three who missed out joined on different days.
    const [a, b] = await db.select({ id: workspaces.id }).from(workspaces).where(isNotNull(workspaces.earlyOfferAt)).limit(2);
    const day = (n: number) => new Date(Date.UTC(2020, 0, n));
    const made = [];
    for (const n of [3, 1, 2]) {
      const w = await createWorkspace(db, { name: `day ${n}` });
      await db.update(workspaces).set({ createdAt: day(n) }).where(eq(workspaces.id, w.id));
      made.push(w.id);
    }
    for (const w of [a!, b!]) await db.delete(workspaces).where(eq(workspaces.id, w.id));
    expect(await giveMissedEarlyOffers(db)).toBe(2);
    expect(await Promise.all(made.map(bonus))).toEqual([0, EARLY_OFFER.actions, EARLY_OFFER.actions]);
  });
});
