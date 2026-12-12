/** Shows right away when you open another page, while the server gets it ready. */
export default function Loading() {
  return (
    <div aria-busy="true" className="max-w-[920px] animate-pulse">
      <span className="sr-only" role="status">
        Loading
      </span>
      <div className="h-9 w-56 rounded-md bg-rule/70" />
      <div className="mt-4 h-4 w-3/5 rounded bg-rule/60" />
      <div className="mt-2 h-4 w-2/5 rounded bg-rule/60" />
      <div className="mt-10 h-40 rounded-[10px] bg-rule/40" />
      <div className="mt-4 h-40 rounded-[10px] bg-rule/40" />
    </div>
  );
}
