import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { findReferrer, REF_COOKIE } from "@/lib/referrals";

/** An invite link. Remembers who invited this visitor for 30 days, then opens signup. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const referrer = await findReferrer(await getDb(), code);
  if (!referrer?.referralCode) return NextResponse.redirect(new URL("/", req.url));
  const res = NextResponse.redirect(new URL("/signup", req.url));
  res.cookies.set(REF_COOKIE, referrer.referralCode, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
