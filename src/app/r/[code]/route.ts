import { eq, sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { links } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

/** Tracked launch links: count the click, then send the visitor on with UTM tags. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{4,16}$/.test(code)) return NextResponse.redirect(new URL("/", req.url));
  const db = await getDb();
  const [link] = await db
    .update(links)
    .set({ clicks: sql`${links.clicks} + 1`, lastClickedAt: new Date() })
    .where(eq(links.code, code))
    .returning({ url: links.url });
  if (!link) return NextResponse.redirect(new URL("/", req.url));
  return NextResponse.redirect(link.url, { status: 302, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer-when-downgrade" } });
}
