import Link from "next/link";
import { CATALOG } from "@/lib/integrations/catalog";
import { FOCUS_GAIN } from "@/lib/integrations/focus";
import type { FocusStatus } from "@/lib/integrations/readiness";
import type { IntegrationId } from "@/lib/types";

const SHOWN = 3;

function names(ids: IntegrationId[]): string {
  const list = ids.map((id) => CATALOG[id].name);
  return list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

/** Above the drafts: which focus tools Claude writes for, and the few that are most worth connecting next. */
export function FocusNote({ status }: { status: FocusStatus }) {
  const next = status.missing.slice(0, SHOWN);
  if (!status.on.length && !next.length) return null;
  return (
    <div className="mt-4 rounded-[10px] border border-rule bg-white px-4 py-3 text-[14px] leading-relaxed sm:px-5">
      {status.on.length ? (
        <p>
          <span className="font-semibold">Claude is focused on</span> {names(status.on)}.
        </p>
      ) : null}
      {next.length ? (
        <>
          <p className={status.on.length ? "mt-2 text-slate" : "text-slate"}>Plans go to connected tools first. Worth connecting next:</p>
          <ul className="mt-1 space-y-0.5">
            {next.map(({ id, locked }) => (
              <li key={id}>
                <Link href={locked ? "/app/billing" : `/app/tools#tool-${id}`} className="font-medium underline underline-offset-4">
                  {locked ? `Get ${CATALOG[id].name} on Starter` : `Connect ${CATALOG[id].name}`}
                </Link>
                <span className="text-slate">{FOCUS_GAIN[id] ? `, and ${FOCUS_GAIN[id]}.` : "."}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
