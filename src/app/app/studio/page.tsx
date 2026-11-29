import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth/session";
import { isConnected, listConnections } from "@/lib/store";
import { PhotoStudio } from "@/components/photo-studio";

export const metadata: Metadata = { title: "Post images" };
export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const { db, workspace } = await requireWorkspace();
  const canva = isConnected((await listConnections(db, workspace.id)).get("canva"));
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
          <span className="font-semibold">Download it</span> <span className="text-slate">in one size or every size, and add it to the post when you publish.</span>
        </li>
      </ol>
      <p className="mt-3 max-w-[64ch] text-[14px] text-slate">
        Want a full design instead?{" "}
        {canva ? (
          "Every post in the queue has a Design it in Canva button."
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
        <PhotoStudio />
      </div>
    </div>
  );
}
