import { SUPPORT_EMAIL } from "@/lib/support";

export function SupportLink({ className = "" }: { className?: string }) {
  return (
    <a href={`mailto:${SUPPORT_EMAIL}`} className={`underline underline-offset-4 ${className}`}>
      {SUPPORT_EMAIL}
    </a>
  );
}
