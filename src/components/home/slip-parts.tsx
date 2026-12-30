/** The four parts of one message's slip, in order. Decoration: each step's text says the same in words. */
export const SLIP_PARTS = [ReadPart, FindPart, WritePart, ApprovePart] as const;

function ReadPart() {
  const rows = [
    ["What it is", "Explains why revenue moved, in plain English"],
    ["Who it is for", "Finance leads at small software companies"],
    ["Goal", "50 new trials a month"],
  ];
  return (
    <div className="px-5 pt-4 pb-4">
      <p className="flex items-baseline justify-between gap-4 text-[13px] text-slate">
        <b className="text-[17px] font-bold text-ink">ledgerline.app</b>
        Claude&rsquo;s read
      </p>
      <dl className="mt-2.5 grid grid-cols-[92px_1fr] gap-x-3 gap-y-1 text-[13.5px] leading-snug">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function FindPart() {
  return (
    <div className="border-t border-rule px-5 pt-3.5 pb-4">
      <p className="flex items-baseline justify-between gap-4 text-[13px] text-slate">
        <b className="text-[14.5px] font-bold text-ink">Mia Chen, finance lead</b>
        LinkedIn, Dec 28
      </p>
      <p className="mt-1.5 text-[15.5px] leading-[1.42]">
        &ldquo;Month end took me <mark>two full days</mark> again. I can see that revenue moved. I still <mark>can&rsquo;t say why</mark>.&rdquo;
      </p>
    </div>
  );
}

function WritePart() {
  return (
    <div className="border-t border-rule px-5 pt-3.5 pb-4">
      <p className="text-[13px] text-slate">To Mia, from your Gmail</p>
      <p className="mt-1.5 text-[14.5px] leading-[1.48]">
        Hi Mia, you wrote that month end took <mark>two full days</mark> and you still <mark>could not say why</mark> revenue moved. I built Ledgerline for
        that part. It reads your billing and writes the why in plain English. Want to try it on December? Sam
      </p>
    </div>
  );
}

function ApprovePart() {
  return (
    <div className="flex items-center gap-2 border-t border-rule px-5 py-3.5 text-[14px]">
      <span className="slip-approve inline-flex h-9 items-center rounded-[6px] bg-go px-4 font-semibold text-white">Approve</span>
      <span className="inline-flex h-9 items-center rounded-[6px] border border-stop/40 px-3.5 font-semibold text-stop">Deny</span>
      <span className="inline-flex h-9 items-center px-2 font-medium text-slate">Edit</span>
      <span className="num ml-auto text-right text-[13px] leading-tight text-slate">
        Goes out
        <b className="block font-bold text-ink">Wed 10:00 AM</b>
      </span>
    </div>
  );
}
