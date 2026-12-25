import { beforeAll, describe, expect, it, vi } from "vitest";

const created: Array<{ voice: string }> = [];
let session: unknown;

vi.mock("@/lib/auth/session", () => ({ requireWorkspace: async () => session }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/lib/agent/launches", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agent/launches")>()),
  createLaunch: async (_db: unknown, _workspace: unknown, input: { voice: string }) => {
    created.push(input);
    return { id: "lch_voice" };
  },
}));

import { getDb } from "@/lib/db";
import { createWorkspace, getWorkspaceById } from "@/lib/store";
import { createFromSetupAction } from "./launches";

describe("creating a launch from the setup screens", () => {
  beforeAll(async () => {
    const db = await getDb();
    const made = await createWorkspace(db, { name: "Voice test", timezone: "UTC" });
    session = { db, workspace: (await getWorkspaceById(db, made.id))!, user: { id: "usr_voice" } };
  });

  it("saves the voice typed in setup on the new launch", async () => {
    await expect(
      createFromSetupAction({
        name: "CONNEX",
        type: "growth",
        product: "Ship overseas orders",
        audience: "Thai online sellers",
        goal: "100 signups",
        launchDate: "2099-01-01",
        link: "https://connexglobal.co",
        channels: ["gmail"],
        brief: null,
        voice: "  Write in Thai. Friendly.  ",
      }),
    ).rejects.toThrow("redirect /app/launches/lch_voice");
    expect(created.at(-1)?.voice).toBe("Write in Thai. Friendly.");
  });
});
