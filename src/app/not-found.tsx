import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-[56ch] px-4 py-24">
      <h1 className="text-[30px] font-semibold tracking-tight">Nothing here</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-slate">That page or launch does not exist. It may have been deleted.</p>
      <Link href="/app/launches" className="btn btn-ink mt-6">
        Go to launches
      </Link>
    </div>
  );
}
