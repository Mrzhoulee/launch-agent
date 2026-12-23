import type { Db } from "../db";
import { actions, launches, tasks, type Action, type Workspace } from "../db/schema";
import { newId } from "../ids";
import type { ActionPayload, IntegrationId } from "../types";

/** For tests: one draft waiting in the queue, with the launch and task it belongs to. */
export async function addDraft(
  db: Db,
  workspace: Workspace,
  payload: ActionPayload,
  fields: Partial<Action> & { launchName?: string; taskTitle?: string; tool?: IntegrationId } = {},
): Promise<Action> {
  const { launchName = "Trail Notes", taskTitle = "Launch day post", tool = "discord", ...rest } = fields;
  const createdAt = fields.createdAt ?? new Date();
  const launchId = newId("lch");
  const taskId = newId("tsk");
  await db.insert(launches).values({
    id: launchId,
    workspaceId: workspace.id,
    name: launchName,
    type: "product",
    product: "Hiking notes",
    audience: "Hikers",
    goal: "100 signups",
    launchDate: "2027-01-14",
    channels: [tool],
    contacts: [],
    createdAt,
  });
  await db.insert(tasks).values({
    id: taskId,
    launchId,
    offsetDays: 0,
    dueDate: "2027-01-14",
    dueTime: "18:00",
    channel: tool,
    kind: payload.kind,
    title: taskTitle,
    brief: "",
    status: "drafted",
    createdAt,
  });
  const [row] = await db
    .insert(actions)
    .values({
      id: newId("acn"),
      workspaceId: workspace.id,
      launchId,
      taskId,
      integrationId: tool,
      kind: payload.kind,
      payload,
      status: "pending",
      scheduledFor: new Date("2027-01-14T18:00:00Z"),
      createdAt,
      ...rest,
    })
    .returning();
  return row!;
}
