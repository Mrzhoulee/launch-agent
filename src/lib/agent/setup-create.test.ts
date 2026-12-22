import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

const analyzeProduct = vi.fn();
vi.mock("./product", () => ({ analyzeProduct: (...args: unknown[]) => analyzeProduct(...args) }));

import { getDb, type Db } from "../db";
import { launches } from "../db/schema";
import { createWorkspace, getWorkspaceById } from "../store";
import type { ProductBrief } from "../types";
import { createLaunch } from "./launches";

const brief: ProductBrief = {
  by: "claude",
  url: "https://fylla.io",
  readAt: "2026-12-22T00:00:00.000Z",
  pageTitle: "Fylla",
  summary: "Fylla turns PDFs into smart forms.",
  whatItDoes: "Turns any PDF into a smart form.",
  whoItsFor: "Operations teams.",
  features: ["PDF import"],
  pricing: "",
  callToAction: "Start free",
  gaps: ["What stays free after the trial"],
};

let db: Db;

describe("creating a launch from the setup screens", () => {
  beforeAll(async () => {
    db = await getDb();
  });

  it("keeps the brief from setup and does not read the page again", async () => {
    const created = await createWorkspace(db, { name: "Setup test", timezone: "UTC" });
    const workspace = (await getWorkspaceById(db, created.id))!;
    const launch = await createLaunch(
      db,
      workspace,
      {
        name: "Fylla relaunch",
        type: "relaunch",
        product: "Fylla turns any PDF into a smart form.",
        audience: "Operations teams",
        goal: "300 signups",
        goalTarget: 300,
        voice: "",
        link: "https://fylla.io",
        launchDate: "2027-01-15",
        channels: ["x"],
        contacts: [],
      },
      { brief, now: new Date("2026-12-22T12:00:00Z") },
    );
    expect(analyzeProduct).not.toHaveBeenCalled();
    const [row] = await db.select().from(launches).where(eq(launches.id, launch.id));
    expect(row!.productBrief).toEqual(brief);
  });
});
