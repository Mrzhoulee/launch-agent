import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Mark } from "@/components/mark";
import { ScanReportView } from "@/components/scan-report";
import { SupportLink } from "@/components/support-link";
import { getScan } from "@/lib/agent/scan";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

const load = cache(async (id: string) => getScan(await getDb(), id));

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const scan = await load((await params).id);
  if (!scan) return { title: "Product scan", robots: { index: false } };
  const title = `${scan.report.productName} scored ${scan.report.score} out of 100`;
  const description = scan.report.verdict;
  return { title, description, robots: { index: false }, openGraph: { title, description }, twitter: { card: "summary", title, description } };
}

export default async function ScanPage({ params }: { params: Promise<{ id: string }> }) {
  const scan = await load((await params).id);
  if (!scan) notFound();
  const session = await getSession();
  const { report } = scan;
  const read = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(scan.createdAt);

  return (
    <div className="mx-auto max-w-[820px] px-5 py-10 sm:py-12">
      <Link href="/" className="inline-flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
        <Mark />
        Ignita
      </Link>

      <main>
        <p className="mt-10 text-[14px] text-slate">Product scan</p>
        <h1 className="mt-1 text-[34px] leading-tight font-semibold tracking-tight text-balance">{report.productName}</h1>
        <p className="mt-1 text-[14px] text-slate">
          <a href={report.url} target="_blank" rel="noopener noreferrer nofollow" className="text-ink underline underline-offset-4">
            {host(report.url)}
          </a>
          {" · "}Scanned {read}
        </p>

        <section aria-label="Report" className="mt-8 rounded-[12px] border border-rule bg-white px-5 py-6 sm:px-7">
          <ScanReportView report={report} />
        </section>

        <section className="mt-10 rounded-[12px] bg-night px-6 py-6 text-white">
          <p className="text-[19px] font-semibold tracking-tight">Now get it in front of the right people.</p>
          <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-white/75">
            Ignita finds people who need {report.productName}, writes the first message to each, and plans your posts where its buyers are. Nothing goes
            out until you approve it.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <Link href={session ? "/app/launches/new" : "/signup"} className="btn bg-dawn text-night hover:opacity-90">
              {session ? "Start a launch" : "Start free"}
            </Link>
            <Link href="/#scan" className="text-[15px] text-white/80 underline underline-offset-4 hover:text-white">
              Scan another product
            </Link>
          </div>
        </section>
      </main>

      <footer className="mt-8 text-[14px] text-slate">
        Questions? Email <SupportLink className="font-semibold text-ink" />
      </footer>
    </div>
  );
}
