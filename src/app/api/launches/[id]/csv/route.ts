import { and, asc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { actions, launches, tasks } from "@/lib/db/schema";
import { CATALOG, KIND_LABEL } from "@/lib/integrations/catalog";

export const dynamic = "force-dynamic";

/** The launch plan with every task and draft status, as a CSV for spreadsheets. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const { db, workspace } = session;
  const [launch] = await db.select().from(launches).where(and(eq(launches.id, id), eq(launches.workspaceId, workspace.id))).limit(1);
  if (!launch) return new Response("Not found", { status: 404 });

  const plan = await db.select().from(tasks).where(eq(tasks.launchId, launch.id)).orderBy(asc(tasks.dueDate), asc(tasks.dueTime));
  const drafts = await db.select().from(actions).where(eq(actions.launchId, launch.id));
  const byTask = new Map<string, typeof drafts>();
  for (const d of drafts) byTask.set(d.taskId, [...(byTask.get(d.taskId) ?? []), d]);

  const rows: unknown[][] = [["Date", "Time", "Days from launch", "Tool", "Kind", "Title", "Brief", "Task status", "Drafts", "Sent", "Waiting", "Skipped"]];
  for (const t of plan) {
    const list = byTask.get(t.id) ?? [];
    rows.push([
      t.dueDate,
      t.dueTime,
      t.offsetDays,
      CATALOG[t.channel].name,
      KIND_LABEL[t.kind],
      t.title,
      t.brief,
      t.status,
      list.length,
      list.filter((d) => d.status === "executed").length,
      list.filter((d) => d.status === "pending").length,
      list.filter((d) => d.status === "rejected").length,
    ]);
  }
  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${launch.name.replace(/[^\w-]+/g, "-")}-plan.csv"`,
    },
  });
}
