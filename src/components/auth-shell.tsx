import Link from "next/link";
import { Mark } from "./mark";

export function AuthShell({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-12">
      <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
        <Mark />
        Launch Agent
      </Link>
      <div className="mt-12 w-full max-w-[400px]">
        <h1 className="text-[28px] font-semibold tracking-tight">{title}</h1>
        {lead ? <p className="mt-2 text-[15px] leading-relaxed text-slate">{lead}</p> : null}
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}
