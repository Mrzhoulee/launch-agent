"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/app", label: "Queue" },
  { href: "/app/claude", label: "Ask Claude" },
  { href: "/app/launches", label: "Launches" },
  { href: "/app/contacts", label: "Contacts" },
  { href: "/app/studio", label: "Photo studio" },
  { href: "/app/tools", label: "Tools" },
  { href: "/app/team", label: "Team" },
  { href: "/app/settings", label: "Settings" },
];

export function Nav({ waiting }: { waiting: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="-mx-1 flex max-w-full gap-1 overflow-x-auto md:mx-0 md:mt-8 md:flex-col">
      {LINKS.map((link) => {
        const active = link.href === "/app" ? pathname === "/app" || pathname === "/app/agent" : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-[14px] whitespace-nowrap transition-colors ${
              active ? "bg-ink text-white" : "text-slate hover:bg-white hover:text-ink"
            }`}
          >
            {link.label}
            {link.href === "/app" && waiting > 0 ? (
              <span className={`num rounded-full px-1.5 text-[12px] font-semibold ${active ? "bg-white/20" : "bg-dawn text-night"}`}>{waiting}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
