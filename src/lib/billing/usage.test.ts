import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { signUp } from "../accounts";
import { getDb, type Db } from "../db";
import { workspaces, type Workspace } from "../db/schema";
import { chargeClaude, outOfFreeActions } from "./usage";

let db: Db;
let n = 0;

/** A new workspace with this many bonus actions on top of the 10 that Free gives. */
async function freeWorkspace(bonusActions: number): Promise<string> {
  const { workspace } = await signUp(db, { name: "Mia", email: `mia.limit${++n}@example.com`, company: "Acme", password: "a long password", timezone: "UTC" });
  await db.update(workspaces).set({ bonusActions }).where(eq(workspaces.id, workspace.id));
  return workspace.id;
}

async function load(id: string): Promise<Workspace> {
  const [row] = await db.select().from(workspaces).where(eq(workspaces.id, id));
  return row!;
}

async function use(id: string, times: number) {
  for (let i = 0; i < times; i++) await chargeClaude(id);
}

beforeAll(async () => {
  db = await getDb();
});

describe("outOfFreeActions", () => {
  it("turns true on the last free action, not before", async () => {
    const id = await freeWorkspace(0);
    await use(id, 9);
    expect(await outOfFreeActions(db, await load(id))).toBe(false);
    await use(id, 1);
    expect(await outOfFreeActions(db, await load(id))).toBe(true);
  });

  it("waits until bonus actions are used too", async () => {
    const id = await freeWorkspace(1);
    await use(id, 10);
    expect(await outOfFreeActions(db, await load(id))).toBe(false);
    await use(id, 1);
    expect(await outOfFreeActions(db, await load(id))).toBe(true);
  });

  it("is never true on a paid plan", async () => {
    const id = await freeWorkspace(0);
    await use(id, 10);
    await db.update(workspaces).set({ plan: "starter", planStatus: "active" }).where(eq(workspaces.id, id));
    expect(await outOfFreeActions(db, await load(id))).toBe(false);
  });
});
