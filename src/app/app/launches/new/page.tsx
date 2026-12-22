import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth/session";
import { allGroups, listContacts } from "@/lib/contact-book";
import { claudeProblem, hasClaude } from "@/lib/config";
import { addDays, localDate } from "@/lib/time";
import { loadToolOptions } from "@/lib/tool-options";
import { LaunchForm } from "@/components/launch-form";
import { LaunchSetup } from "@/components/launch-setup";

export const metadata: Metadata = { title: "New launch" };
export const dynamic = "force-dynamic";

export default async function NewLaunchPage({ searchParams }: { searchParams: Promise<{ manual?: string }> }) {
  const { manual } = await searchParams;
  const { db, workspace } = await requireWorkspace();
  const [tools, people] = await Promise.all([loadToolOptions(db, workspace), listContacts(db, workspace.id)]);
  const today = localDate(new Date(), workspace.timezone);

  // One way to start: the step by step setup. The full form stays one link away, and is all there is without Claude.
  if (hasClaude() && manual !== "1") {
    return (
      <div className="max-w-[760px]">
        <h1 className="text-[30px] font-semibold tracking-tight">Set up your launch</h1>
        <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
          Five short steps. Claude reads your product, shows you what it learned, then builds your plan.
        </p>
        <LaunchSetup tools={tools} today={today} defaultDate={addDays(today, 14)} />
      </div>
    );
  }

  const groups = allGroups(people).map((name) => ({ name, count: people.filter((p) => !p.doNotContact && p.groups.includes(name)).length }));
  return (
    <div className="max-w-[860px]">
      <h1 className="text-[30px] font-semibold tracking-tight">New launch</h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
        Tell Claude what you are launching and when, or pick a growth push for a product that is already live. It builds the plan and
        the checklist now, then drafts each piece ahead of time.
        {hasClaude() ? " Claude reads your product page and plans every day of it. This uses your Claude API credits." : ` ${claudeProblem() ?? ""} Claude has to be working before you can create a launch.`}
      </p>
      {/* The full form on its own: the setup is the place for Claude to fill it in. */}
      <LaunchForm tools={tools} groups={groups} minDate={today} defaultDate={addDays(today, 14)} canClaude={false} />
    </div>
  );
}
