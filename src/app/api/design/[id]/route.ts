import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { actions, launches } from "@/lib/db/schema";
import { designFile } from "@/lib/design/make";
import { designNeed } from "@/lib/design/need";

export const dynamic = "force-dynamic";

/** The design for one draft as a PowerPoint file, for people who open it in Canva themselves instead of connecting it. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const [row] = await session.db
    .select({ action: actions, launch: { id: launches.id, name: launches.name, link: launches.link } })
    .from(actions)
    .innerJoin(launches, eq(actions.launchId, launches.id))
    .where(and(eq(actions.id, id), eq(actions.workspaceId, session.workspace.id)))
    .limit(1);
  if (!row || designNeed(row.action.integrationId, row.action.kind) === "never") return new Response("Not found", { status: 404 });
  const { file } = designFile(row.action, row.launch);
  return new Response(new Uint8Array(file), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "content-disposition": `attachment; filename="${row.action.integrationId.replace(/_/g, "-")}-design.pptx"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
