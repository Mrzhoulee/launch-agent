import Link from "next/link";
import { Mark } from "./mark";
import { SupportLink } from "./support-link";

/** Layout for the Terms and Privacy pages. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-[760px] px-5 py-12">
      <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
        <Mark />
        Ignita
      </Link>
      <h1 className="d3 mt-10 text-[clamp(32px,4.6vw,48px)] text-night">{title}</h1>
      <p className="mt-3 text-[14px] text-slate">Last updated {updated}</p>
      <div className="legal mt-8 space-y-6 text-[15px] leading-relaxed [&_h2]:mt-8 [&_h2]:text-[19px] [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
        {children}
      </div>
      <p className="mt-12 text-[14px] text-slate">
        <Link href="/terms" className="underline underline-offset-4">
          Terms
        </Link>{" "}
        ·{" "}
        <Link href="/privacy" className="underline underline-offset-4">
          Privacy
        </Link>{" "}
        · Support: <SupportLink />
      </p>
    </main>
  );
}
