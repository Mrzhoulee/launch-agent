import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-[56ch] px-4 py-24">
      <h1 className="d3 text-[clamp(32px,4.6vw,48px)] text-night">Nothing here</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-slate">That page or launch does not exist. It may have been deleted.</p>
      <Link href="/app/launches" className="btn btn-ink mt-6">
        Go to launches
      </Link>
    </main>
  );
}
