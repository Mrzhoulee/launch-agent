import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "../db";
import { createWorkspace } from "../store";
import { createLaunch } from "./launches";
import { tickAll } from "./runner";

const NIGHT = new Date("2026-11-01T19:00:00Z");
let db: Db;
let busyId: string;

describe("the hourly run across workspaces", () => {
  beforeAll(async () => {
    db = await getDb();
    for (const name of ["Quiet one", "Quiet two", "Quiet three"]) await createWorkspace(db, { name, timezone: "Asia/Bangkok" });
    const busy = await createWorkspace(db, { name: "Launching", timezone: "Asia/Bangkok" });
    busyId = busy.id;
    await createLaunch(
      db,
      busy,
      {
        name: "Acme",
        type: "product",
        product: "A dashboard that explains why revenue moved",
        audience: "B2B SaaS founders",
        goal: "200 signups",
        goalTarget: 200,
        voice: "",
        link: "",
        launchDate: "2026-11-14",
        channels: ["gmail", "x"],
        contacts: [],
      },
      { now: NIGHT },
    );
  });

  it("runs workspaces with a live launch first", async () => {
    const results = await tickAll(db, NIGHT, 0);
    expect(results).toHaveLength(1);
    expect(results[0]!.workspaceId).toBe(busyId);
  });

  it("reaches every workspace when there is time", async () => {
    const results = await tickAll(db, NIGHT);
    expect(results).toHaveLength(4);
    expect(results.every((r) => !r.error)).toBe(true);
  });
});
