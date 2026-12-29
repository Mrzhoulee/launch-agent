"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/app", label: "Queue", hint: "Approve what goes out" },
  { href: "/app/inbox", label: "Inbox", hint: "Claude answers customers" },
  { href: "/app/sales", label: "Sales", hint: "Start sales conversations" },
  { href: "/app/success", label: "Success rate", hint: "What works, what to change" },
  { href: "/app/claude", label: "Ask Claude", hint: "Change plans by chatting" },
  { href: "/app/launches", label: "Launches", hint: "Plans, dates and results" },
  { href: "/app/prep", label: "Launch prep", hint: "Messages, FAQ, assets, checklist" },
  { href: "/app/contacts", label: "Outreach list", hint: "People Claude emails for you" },
  { href: "/app/studio", label: "Post images", hint: "One photo, sized for every channel" },
  { href: "/app/tools", label: "Tools", hint: "Connect your accounts" },
  { href: "/app/team", label: "Team", hint: "Invite teammates" },
  { href: "/app/billing", label: "Billing", hint: "Plan and usage" },
  { href: "/app/invite", label: "Invite", hint: "Earn free months" },
  { href: "/app/settings", label: "Settings", hint: "Voice, timing, alerts" },
];

/** Only in the founder's menu, and only on a phone. On a computer the link is next to Sign out, where it is always in view. */
const ADMIN = { href: "/app/admin", label: "Admin", hint: "Who uses Ignita, and what it costs" };

export function Nav({ waiting, inbox = 0, sales = 0, admin = false }: { waiting: number; inbox?: number; sales?: number; admin?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="-mx-1 flex max-w-full gap-1 overflow-x-auto md:mx-0 md:mt-8 md:flex-col">
      {(admin ? [...LINKS, ADMIN] : LINKS).map((link) => {
        const active = link.href === "/app" ? pathname === "/app" || pathname === "/app/agent" : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`${link === ADMIN ? "md:hidden " : ""}flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-[14px] whitespace-nowrap transition-colors ${
              active ? "bg-ink text-white" : "text-slate hover:bg-white hover:text-ink"
            }`}
          >
            <span className="flex min-w-0 flex-col">
              {link.label}
              <span className={`hidden text-[12px] leading-snug md:block ${active ? "text-white/70" : "text-slate/80"}`}>{link.hint}</span>
            </span>
            {link.href === "/app" && waiting > 0 ? (
              <span className={`num rounded-full px-1.5 text-[12px] font-semibold ${active ? "bg-white/20" : "bg-dawn text-night"}`}>{waiting}</span>
            ) : null}
            {link.href === "/app/inbox" && inbox > 0 ? (
              <span className={`num rounded-full px-1.5 text-[12px] font-semibold ${active ? "bg-white/20" : "bg-dawn text-night"}`}>{inbox}</span>
            ) : null}
            {link.href === "/app/sales" && sales > 0 ? (
              <span title="Follow ups due" className={`num rounded-full px-1.5 text-[12px] font-semibold ${active ? "bg-white/20" : "bg-dawn text-night"}`}>{sales}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
