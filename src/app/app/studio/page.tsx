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
      <p className="mt-2 max-w-[66ch] text-[15px] leading-relaxed text-slate">
        Make the picture that goes with your launch posts. Upload one photo or screenshot, add your headline, and download it at the right size for
        X, LinkedIn, Instagram, stories and more, so every post has an image that fits. For full design work,
        {canva ? " every post in the queue has a Design it in Canva button." : " "}
        {canva ? null : (
          <>
            <Link href="/app/tools" className="text-ink underline underline-offset-4">
              connect Canva
            </Link>{" "}
            and Claude creates a design at the right size for each post. Clips come with a CapCut script and caption file.
          </>
        )}
      </p>
      <div className="mt-8">
        <PhotoStudio />
      </div>
    </div>
  );
}
