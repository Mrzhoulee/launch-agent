import { asc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { launches, tasks, workspaces } from "@/lib/db/schema";
import { launchFeed } from "@/lib/feed";

export const dynamic = "force-dynamic";

/** Calendar feed of a launch plan. The secret token in the URL is the only key. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const clean = token.replace(/\.ics$/, "");
  if (clean.length < 20) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [row] = await db
    .select({ launch: launches, timezone: workspaces.timezone })
    .from(launches)
    .innerJoin(workspaces, eq(launches.workspaceId, workspaces.id))
    .where(eq(launches.feedToken, clean))
    .limit(1);
  if (!row) return new Response("Not found", { status: 404 });
  const plan = await db.select().from(tasks).where(eq(tasks.launchId, row.launch.id)).orderBy(asc(tasks.dueDate), asc(tasks.dueTime));
  return new Response(launchFeed(row.launch, plan, row.timezone, req.nextUrl.host), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="${row.launch.name.replace(/[^\w-]+/g, "-")}.ics"`,
      "cache-control": "no-store",
    },
  });
}
