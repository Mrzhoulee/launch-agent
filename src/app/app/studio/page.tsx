import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { requireWorkspace } from "@/lib/auth/session";
import { launches } from "@/lib/db/schema";
import { sentImages } from "@/lib/media";
import { formatWhen } from "@/lib/time";
import { isConnected, listConnections } from "@/lib/store";
import { PhotoStudio } from "@/components/photo-studio";
import { SentImages } from "@/components/sent-images";

export const metadata: Metadata = { title: "Post images" };
export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const { db, workspace } = await requireWorkspace();
  const [connections, launchRows, images] = await Promise.all([
    listConnections(db, workspace.id),
    db
      .select({ id: launches.id, name: launches.name, status: launches.status })
      .from(launches)
      .where(and(eq(launches.workspaceId, workspace.id), inArray(launches.status, ["active", "paused"])))
      .orderBy(desc(launches.createdAt)),
    sentImages(db, workspace.id),
  ]);
  const canva = isConnected(connections.get("canva"));
  const allNames = new Map(
    (await db.select({ id: launches.id, name: launches.name }).from(launches).where(eq(launches.workspaceId, workspace.id))).map((l) => [l.id, l.name]),
  );
  const now = new Date();
  return (
    <div className="max-w-[1100px]">
      <h1 className="text-[30px] font-semibold tracking-tight">Post images</h1>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-slate">Make the picture for your launch posts, sized right for every channel.</p>
      <ol className="mt-4 max-w-[64ch] list-decimal space-y-1.5 pl-5 text-[15px] leading-relaxed">
        <li>
          <span className="font-semibold">Choose a photo.</span> <span className="text-slate">A product shot, a screenshot or a team photo.</span>
        </li>
        <li>
          <span className="font-semibold">Pick a size</span> <span className="text-slate">on the right, like X, LinkedIn or Instagram. Drag the photo to frame it.</span>
        </li>
        <li>
          <span className="font-semibold">Add a headline</span> <span className="text-slate">if you want text on the image, like Launching today.</span>
        </li>
        <li>
          <span className="font-semibold">Send it to Claude.</span>{" "}
          <span className="text-slate">Pick the launch and Claude puts the image on its posts, sized for each channel, and posts it with them. Or download it.</span>
        </li>
      </ol>
      <p className="mt-3 max-w-[64ch] text-[14px] text-slate">
        Want a full design instead?{" "}
        {canva ? (
          "Claude makes a Canva design for the posts in the queue that need one."
        ) : (
          <>
            <Link href="/app/tools" className="text-ink underline underline-offset-4">
              Connect Canva
            </Link>{" "}
            and Claude makes a design at the right size for each post.
          </>
        )}
      </p>
      <div className="mt-8">
        <PhotoStudio launches={launchRows.map((l) => ({ id: l.id, name: l.name }))} />
      </div>
      <SentImages
        images={images.map((i) => ({
          groupId: i.groupId,
          previewId: i.previewId,
          launchName: allNames.get(i.launchId) ?? "A launch",
          description: i.description,
          when: formatWhen(i.createdAt, workspace.timezone, now),
        }))}
      />
    </div>
  );
}
