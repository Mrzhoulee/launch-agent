import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import { Nav } from "@/components/nav";
import { Mark } from "@/components/mark";
import { isDemoMode } from "@/lib/config";

export const metadata: Metadata = {
  title: "Launch Agent",
  description: "Connect your tools, set a launch date, and wake up to a launch that is already running.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const demo = isDemoMode();
  return (
    <html lang="en">
      <body>
        <div className="mx-auto flex min-h-dvh max-w-[1240px] flex-col md:flex-row">
          <aside className="flex shrink-0 flex-col items-start gap-3 border-b border-rule px-4 py-3 md:sticky md:top-0 md:h-dvh md:w-56 md:flex-col md:items-stretch md:justify-start md:border-r md:border-b-0 md:px-5 md:py-7">
            <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
              <Mark />
              Launch Agent
            </Link>
            <Nav />
            {demo ? (
              <p className="hidden text-[13px] leading-snug text-slate md:mt-auto md:block">
                Demo mode. Tools you have not connected are simulated, so nothing leaves this app.
              </p>
            ) : null}
          </aside>
          <main className="min-w-0 flex-1 px-4 pt-6 pb-24 md:px-12 md:pt-10">{children}</main>
        </div>
      </body>
    </html>
  );
}
