/** A sun clearing the horizon: the agent works overnight, you wake up to it. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect className="mark-tile" width="24" height="24" rx="6" fill="var(--color-night)" />
      <path d="M6.5 15.5a5.5 5.5 0 0 1 11 0Z" fill="var(--color-dawn)" />
      <path d="M4 15.5h16" stroke="var(--color-paper)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M8 18.5h8" stroke="var(--color-paper)" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}
