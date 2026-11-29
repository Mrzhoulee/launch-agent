import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { mediaFile } from "@/lib/media";

export const dynamic = "force-dynamic";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Serves an image sent to Claude, only to people in the same workspace. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const row = await mediaFile(session.db, session.workspace.id, id);
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(row.data, "base64"), {
    headers: {
      "content-type": row.mime,
      "content-disposition": `inline; filename="launch-${row.size}-${row.width}x${row.height}.${EXT[row.mime] ?? "img"}"`,
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}
