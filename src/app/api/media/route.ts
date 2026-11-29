import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import { describeImage } from "@/lib/agent/vision";
import { getSession } from "@/lib/auth/session";
import { launches, media } from "@/lib/db/schema";
import { newId } from "@/lib/ids";
import { attachToPendingPosts, MAX_IMAGE_BYTES, MEDIA_SPECS } from "@/lib/media";
import { logActivity } from "@/lib/store";
import { MEDIA_SIZES } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Checks the file really is a JPEG, PNG or WebP, whatever the browser said. */
function imageType(bytes: Buffer): string | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/**
 * "Send to Claude" from Post images. Saves the image for a launch in every post
 * size, has Claude describe it, and puts it on the launch's posts.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return fail("Sign in again, then send the image.", 401);
  const { db, workspace, user } = session;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("The image did not come through. Try again.");
  }

  const launchId = String(form.get("launchId") ?? "");
  const [launch] = await db
    .select({ id: launches.id, name: launches.name })
    .from(launches)
    .where(and(eq(launches.id, launchId), eq(launches.workspaceId, workspace.id)))
    .limit(1);
  if (!launch) return fail("Pick the launch this image is for.");

  const groupId = newId("grp");
  const now = new Date();
  const rows = [];
  for (const size of MEDIA_SIZES) {
    const file = form.get(size);
    if (!(file instanceof File)) return fail("Part of the image is missing. Try again.");
    if (file.size > MAX_IMAGE_BYTES) return fail("That image is too large. Try a smaller photo.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = imageType(bytes);
    if (!mime) return fail("Use a JPEG, PNG or WebP image.");
    rows.push({
      id: newId("med"),
      workspaceId: workspace.id,
      launchId: launch.id,
      groupId,
      size,
      width: MEDIA_SPECS[size].width,
      height: MEDIA_SPECS[size].height,
      mime,
      data: bytes.toString("base64"),
      createdAt: now,
    });
  }

  const wide = rows.find((r) => r.size === "social") ?? rows[0]!;
  const description = await describeImage(workspace.id, wide.data, wide.mime);
  // One row at a time keeps each database request small.
  for (const row of rows) await db.insert(media).values({ ...row, description });

  const attached = await attachToPendingPosts(db, workspace.id, launch.id);
  await logActivity(db, {
    workspaceId: workspace.id,
    launchId: launch.id,
    userId: user.id,
    message: `Image sent to Claude${attached ? ` and added to ${attached} ${attached === 1 ? "post" : "posts"}` : ""}.`,
  });
  revalidatePath("/app", "layout");
  return Response.json({ attached, description, launchName: launch.name });
}
