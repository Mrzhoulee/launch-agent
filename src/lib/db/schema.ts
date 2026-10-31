import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type {
  ActionKind,
  ActionPayload,
  ActionResult,
  ActionStatus,
  Contact,
  IntegrationId,
  LaunchStatus,
  TaskStatus,
  Trust,
} from "../types";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull(),
  /** Local hour (0 to 23) when the overnight run happens. */
  nightHour: integer("night_hour").notNull().default(2),
  /** Local date (YYYY-MM-DD) of the last overnight run, so it runs once per night. */
  lastNightRun: text("last_night_run"),
  createdAt: timestamp("created_at").notNull(),
});

export const launches = sqliteTable(
  "launches",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    product: text("product").notNull(),
    audience: text("audience").notNull(),
    goal: text("goal").notNull(),
    voice: text("voice").notNull().default(""),
    /** Local date in the workspace timezone, YYYY-MM-DD. */
    launchDate: text("launch_date").notNull(),
    channels: text("channels", { mode: "json" }).$type<IntegrationId[]>().notNull(),
    contacts: text("contacts", { mode: "json" }).$type<Contact[]>().notNull(),
    status: text("status").$type<LaunchStatus>().notNull().default("active"),
    plannedBy: text("planned_by").$type<"claude" | "template">(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("launches_workspace_idx").on(t.workspaceId)],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    offsetDays: integer("offset_days").notNull(),
    /** Local date, YYYY-MM-DD. */
    dueDate: text("due_date").notNull(),
    /** Local time, HH:mm. */
    dueTime: text("due_time").notNull(),
    channel: text("channel").$type<IntegrationId>().notNull(),
    kind: text("kind").$type<ActionKind>().notNull(),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    status: text("status").$type<TaskStatus>().notNull().default("planned"),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("tasks_launch_idx").on(t.launchId)],
);

export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    trigger: text("trigger").$type<"schedule" | "manual">().notNull(),
    startedAt: timestamp("started_at").notNull(),
    finishedAt: timestamp("finished_at"),
    summary: text("summary"),
    stats: text("stats", { mode: "json" }).$type<RunStats>(),
  },
  (t) => [index("runs_workspace_idx").on(t.workspaceId)],
);

export type RunStats = {
  launches: number;
  drafted: number;
  waiting: number;
  autoApproved: number;
  sent: number;
  failed: number;
};

export const actions = sqliteTable(
  "actions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id")
      .notNull()
      .references(() => launches.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    integrationId: text("integration_id").$type<IntegrationId>().notNull(),
    kind: text("kind").$type<ActionKind>().notNull(),
    payload: text("payload", { mode: "json" }).$type<ActionPayload>().notNull(),
    status: text("status").$type<ActionStatus>().notNull(),
    scheduledFor: timestamp("scheduled_for").notNull(),
    result: text("result", { mode: "json" }).$type<ActionResult>(),
    error: text("error"),
    createdAt: timestamp("created_at").notNull(),
    decidedAt: timestamp("decided_at"),
    executedAt: timestamp("executed_at"),
  },
  (t) => [
    index("actions_workspace_status_idx").on(t.workspaceId, t.status),
    index("actions_launch_idx").on(t.launchId),
  ],
);

export const connections = sqliteTable(
  "connections",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    integrationId: text("integration_id").$type<IntegrationId>().notNull(),
    trust: text("trust").$type<Trust>().notNull().default("ask"),
    /** Encrypted JSON. Never sent to the browser. */
    secrets: text("secrets"),
    /** Human readable account name, for example the Google account email. */
    label: text("label"),
    connectedAt: timestamp("connected_at"),
  },
  (t) => [uniqueIndex("connections_workspace_integration_idx").on(t.workspaceId, t.integrationId)],
);

export const activity = sqliteTable(
  "activity",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    launchId: text("launch_id").references(() => launches.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    level: text("level").$type<"info" | "success" | "warning" | "error">().notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("activity_workspace_idx").on(t.workspaceId, t.createdAt)],
);

export type Workspace = typeof workspaces.$inferSelect;
export type Launch = typeof launches.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Action = typeof actions.$inferSelect;
export type Connection = typeof connections.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type ActivityEntry = typeof activity.$inferSelect;
