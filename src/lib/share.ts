import { and, asc, eq, ne } from "drizzle-orm";
import { summarizeTasks } from "./agent/planner";
import { appUrl } from "./config";
import type { Db } from "./db";
import { launches, tasks, workspaces, type Launch } from "./db/schema";
import { secretToken } from "./ids";
import type { ActionKind, IntegrationId, LaunchType, PlanPhase, PrepArea } from "./types";

export type SharedTask = { id: string; date: string; time: string; channel: IntegrationId; kind: ActionKind; title: string; brief: string };
export type SharedPrep = { id: string; label: string; why: string; area: PrepArea | null; due: string | null };

/** Everything the public page may show. Anything not listed here stays private. */
export type SharedPlan = {
  workspaceId: string;
  name: string;
  type: LaunchType;
  launchDate: string;
  timezone: string;
  goal: string;
  link: string;
  about: string;
  gaps: string[];
  phases: PlanPhase[];
  prep: SharedPrep[];
  tasks: SharedTask[];
};

export function sharedPlanUrl(token: string): string {
  return `${appUrl()}/plan/${token}`;
}

/** Turns the public page on or off. A link that was turned off never works again: turning it back on makes a new one. */
export async function setPlanPublic(db: Db, launch: Launch, on: boolean): Promise<string | null> {
  const token = on ? (launch.shareToken ?? secretToken()) : null;
  await db.update(launches).set({ shareToken: token }).where(eq(launches.id, launch.id));
  return token;
}

/** Emails and calendar invites can name the people they are for, so the public page only says that one is planned. */
const PERSONAL: Partial<Record<ActionKind, string>> = { email: "Personal outreach email", event: "Calendar invite" };

export async function loadSharedPlan(db: Db, token: string): Promise<SharedPlan | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [row] = await db
    .select({ launch: launches, timezone: workspaces.timezone })
    .from(launches)
    .innerJoin(workspaces, eq(launches.workspaceId, workspaces.id))
    .where(eq(launches.shareToken, token))
    .limit(1);
  if (!row) return null;
  const { launch, timezone } = row;
  const plan = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.launchId, launch.id), ne(tasks.status, "skipped")))
    .orderBy(asc(tasks.dueDate), asc(tasks.dueTime));

  return {
    workspaceId: launch.workspaceId,
    name: launch.name,
    type: launch.type,
    launchDate: launch.launchDate,
    timezone,
    goal: launch.goal,
    link: launch.link,
    // The founder's own description can hold notes meant for Claude, so only what Claude read from the page is shown.
    about: launch.productBrief?.summary ?? "",
    gaps: launch.productBrief?.gaps ?? [],
    phases: launch.planSummary?.length ? launch.planSummary : summarizeTasks(plan, launch.type),
    prep: launch.checklist.map((i) => ({ id: i.id, label: i.label, why: i.why ?? "", area: i.area ?? null, due: i.due ?? null })),
    tasks: plan.map((t) => ({
      id: t.id,
      date: t.dueDate,
      time: t.dueTime,
      channel: t.channel,
      kind: t.kind,
      title: PERSONAL[t.kind] ?? t.title,
      brief: PERSONAL[t.kind] ? "" : t.brief,
    })),
  };
}
