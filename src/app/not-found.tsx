import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-[56ch]">
      <h1 className="text-[30px] font-semibold tracking-tight">Nothing here</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-slate">That page or launch does not exist. It may have been deleted.</p>
      <Link href="/launches" className="btn btn-ink mt-6">
        Go to launches
      </Link>
    </div>
  );
}
