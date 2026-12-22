import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "./db";
import { actions, launches, prospects, tasks, type Workspace } from "./db/schema";
import { newId } from "./ids";
import { fillSenderName } from "./sender";
import { createWorkspace } from "./store";
import { checkPayload } from "./checks";

const NOW = new Date("2026-12-22T10:00:00Z");
let db: Db;
let ws: Workspace;
let launchId: string;

async function item(status: "pending" | "executed", body: string) {
  const taskId = newId("tsk");
  await db.insert(tasks).values({ id: taskId, launchId, offsetDays: 0, dueDate: "2026-12-22", dueTime: "09:00", channel: "gmail", kind: "email", title: "Email", brief: "x", status: "drafted", createdAt: NOW });
  const id = newId("acn");
  await db.insert(actions).values({
    id,
    workspaceId: ws.id,
    launchId,
    taskId,
    integrationId: "gmail",
    kind: "email",
    payload: { kind: "email", to: "a@b.co", toName: "A", subject: "hi", body },
    status,
    scheduledFor: NOW,
    createdAt: NOW,
  });
  return id;
}
const bodyOf = async (id: string) => {
  const [a] = await db.select().from(actions).where(eq(actions.id, id));
  return a!.payload.kind === "email" ? a!.payload.body : "";
};

describe("fillSenderName", () => {
  beforeAll(async () => {
    db = await getDb();
    ws = await createWorkspace(db, { name: "Asteroid", timezone: "Asia/Bangkok" });
    launchId = newId("lch");
    await db.insert(launches).values({
      id: launchId,
      workspaceId: ws.id,
      name: "CONNEX",
      type: "growth",
      product: "Orders",
      audience: "Sellers",
      goal: "10",
      link: "https://connexglobal.co",
      launchDate: "2026-12-20",
      channels: ["x"],
      contacts: [],
      createdAt: NOW,
    });
  });

  it("signs every waiting draft and Sales draft, and leaves sent ones alone", async () => {
    const waiting = await item("pending", "Thanks,\n[Your name]");
    const sent = await item("executed", "Thanks,\n[Your name]");
    const personId = newId("pro");
    await db.insert(prospects).values({
      id: personId,
      workspaceId: ws.id,
      launchId,
      name: "Dana",
      channel: "email",
      email: "dana@fylla.io",
      research: { fit: "strong", fitReason: "", hook: "", whyNow: "", source: "" },
      subject: "hi",
      message: "Hi Dana,\n\nWorth a look?\n\n[your name]",
      followUps: ["Bump.\n[Your name]", ""],
      createdAt: NOW,
      updatedAt: NOW,
    });

    expect(await fillSenderName(db, ws.id, "Otto")).toEqual({ drafts: 1, sales: 1 });
    expect(await bodyOf(waiting)).toBe("Thanks,\nOtto");
    expect(await bodyOf(sent)).toBe("Thanks,\n[Your name]");
    const [p] = await db.select().from(prospects).where(eq(prospects.id, personId));
    expect(p!.message).toBe("Hi Dana,\n\nWorth a look?\n\nOtto");
    expect(p!.followUps[0]).toBe("Bump.\nOtto");
  });
});

describe("the [Your name] warning", () => {
  it("points to Settings, where one name signs every draft", () => {
    expect(checkPayload({ kind: "post", text: "Thanks, [Your name]" })).toEqual(["Add your name in Settings and Ignita signs every draft, or fill in [Your name] here."]);
    expect(checkPayload({ kind: "post", text: "Live: [link] [Your name]" })).toEqual([
      "Fill in [link] before approving.",
      "Add your name in Settings and Ignita signs every draft, or fill in [Your name] here.",
    ]);
  });
});
