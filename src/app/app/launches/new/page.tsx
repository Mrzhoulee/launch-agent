import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth/session";
import { allGroups, listContacts } from "@/lib/contact-book";
import { claudeProblem, hasClaude, isDemoMode } from "@/lib/config";
import { CATALOG, isChannel, sortByCategory } from "@/lib/integrations/catalog";
import { postizCanPublish } from "@/lib/integrations/postiz";
import { isConnected, listConnections } from "@/lib/store";
import { addDays, localDate } from "@/lib/time";
import { INTEGRATION_IDS } from "@/lib/types";
import { LaunchForm, type ToolOption } from "@/components/launch-form";
import { toolAllowed } from "@/lib/billing/usage";

export const metadata: Metadata = { title: "New launch" };
export const dynamic = "force-dynamic";

export default async function NewLaunchPage() {
  const { db, workspace } = await requireWorkspace();
  const [connections, people] = await Promise.all([listConnections(db, workspace.id), listContacts(db, workspace.id)]);
  const demo = isDemoMode();
  const today = localDate(new Date(), workspace.timezone);

  const tools: ToolOption[] = sortByCategory(INTEGRATION_IDS.filter(isChannel)).map((id) => {
    const meta = CATALOG[id];
    const locked = !toolAllowed(workspace, id);
    const viaPostiz = !isConnected(connections.get(id)) && postizCanPublish(id) && isConnected(connections.get("postiz")) && toolAllowed(workspace, "postiz");
    const connected = isConnected(connections.get(id)) || viaPostiz;
    const handoff = meta.connect.type === "handoff";
    return {
      id,
      name: meta.name,
      category: meta.category,
      locked,
      status: locked
        ? "On Starter and up"
        : viaPostiz
        ? "Posted for you by Postiz"
        : connected
          ? "Connected"
          : postizCanPublish(id)
            ? "You post it yourself until Postiz is connected"
            : handoff
              ? "You post it yourself, Claude fills it in"
              : demo
                ? "Simulated until connected"
                : "Not connected",
      checked: !locked && (connected || (handoff && ["x", "linkedin", "product_hunt"].includes(id))),
    };
  });
  const groups = allGroups(people).map((name) => ({ name, count: people.filter((p) => !p.doNotContact && p.groups.includes(name)).length }));

  return (
    <div className="max-w-[860px]">
      <h1 className="text-[30px] font-semibold tracking-tight">New launch</h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-slate">
        Tell Claude what you are launching and when, or pick a growth push for a product that is already live. It builds the plan and
        the checklist now, then drafts each piece ahead of time.
        {hasClaude() ? " Claude reads your product page and plans every day of it. This uses your Claude API credits." : ` ${claudeProblem() ?? ""} Claude has to be working before you can create a launch.`}
      </p>
      <LaunchForm tools={tools} groups={groups} minDate={today} defaultDate={addDays(today, 14)} canClaude={hasClaude()} />
    </div>
  );
}
