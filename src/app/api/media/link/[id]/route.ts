import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { media } from "@/lib/db/schema";
import { mediaLinkValid } from "@/lib/media-link";

export const dynamic = "force-dynamic";

/** Serves one image to a social tool that fetches it by URL, only with a valid signed link. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = req.nextUrl.searchParams;
  if (!mediaLinkValid(id, q.get("exp"), q.get("sig"))) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [row] = await db.select({ data: media.data, mime: media.mime }).from(media).where(eq(media.id, id)).limit(1);
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(row.data, "base64"), {
    headers: { "content-type": row.mime, "cache-control": "private, max-age=600", "x-content-type-options": "nosniff" },
  });
}
