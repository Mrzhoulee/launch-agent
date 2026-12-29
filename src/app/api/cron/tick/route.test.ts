import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { workspaces } from "@/lib/db/schema";
import { EARLY_OFFER } from "@/lib/early-offer";
import { createWorkspace } from "@/lib/store";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

const run = (secret: string) => GET(new NextRequest("http://localhost/api/cron/tick", { headers: { authorization: `Bearer ${secret}` } }));

it("gives missed early offers on the scheduled run, and only there", async () => {
  vi.stubEnv("CRON_SECRET", "right");
  const db = await getDb();
  const ws = await createWorkspace(db, { name: "joined before the offer" });
  const bonus = async () => (await db.select().from(workspaces).where(eq(workspaces.id, ws.id)))[0]!.bonusActions;

  expect((await run("wrong")).status).toBe(401);
  expect(await bonus()).toBe(0);

  expect(await (await run("right")).json()).toMatchObject({ ok: true, earlyOffers: 1 });
  expect(await bonus()).toBe(EARLY_OFFER.actions);

  expect(await (await run("right")).json()).toMatchObject({ ok: true, earlyOffers: 0 });
  expect(await bonus()).toBe(EARLY_OFFER.actions);
});
