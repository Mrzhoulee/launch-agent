import Link from "next/link";
import { Fragment } from "react";

const PAGES: Record<string, string> = { "Billing page": "/app/billing", "Invite page": "/app/invite" };

/** A limit message where the pages it names are links, so upgrading is one click from where the work stopped. */
export function PlanLinks({ text }: { text: string }) {
  return text.split(/(Billing page|Invite page)/).map((part, i) => {
    const href = PAGES[part];
    return href ? (
      <Link key={i} href={href} className="font-semibold underline underline-offset-2">
        {part}
      </Link>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    );
  });
}
