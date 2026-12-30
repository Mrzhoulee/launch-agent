/** Questions that open one at a time or all together. The sun comes up over its line when an answer is open. */
export function Faq({ items }: { items: ReadonlyArray<readonly [question: string, answer: string]> }) {
  return (
    <div className="border-t border-line">
      {items.map(([q, a], i) => (
        <details key={q} open={i === 0} className="group border-b border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 py-5 text-[18.5px] font-semibold [&::-webkit-details-marker]:hidden">
            {q}
            <svg aria-hidden="true" width="30" height="20" viewBox="0 0 30 20" className="flex-none">
              <svg width="30" height="16">
                <circle cx="15" cy="16" r="9" fill="var(--color-dawn)" className="translate-y-[10px] transition-transform duration-[280ms] group-open:translate-y-0" />
              </svg>
              <path d="M1.5 16.5h27" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </summary>
          <p className="mb-6 max-w-[62ch] text-[17px] leading-[1.58] text-muted">{a}</p>
        </details>
      ))}
    </div>
  );
}
