import Link from "next/link";
import { Mark } from "./mark";
import { RingScene } from "./ring-scene";

/** Sign up, sign in and invites: a glass card over the lobby's ring. With steps, sign up shows what happens next. */
export function AuthShell({ title, lead, children, steps }: { title: string; lead?: string; children: React.ReactNode; steps?: boolean }) {
  return (
    <div className="lobby relative flex min-h-dvh flex-col overflow-hidden bg-void text-mist">
      <RingScene look={steps ? "signup" : "login"} />
      <header className="relative z-10 px-[clamp(18px,4vw,40px)] py-[22px]">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2.5 text-[17px] font-semibold tracking-tight">
          <Mark size={28} />
          Ignita
        </Link>
      </header>
      <main className="relative z-10 mx-auto flex w-full max-w-[1360px] flex-1 flex-wrap items-center justify-between gap-10 px-[clamp(18px,4vw,40px)] pt-2 pb-12">
        <section className="lobby-forms rise min-w-0 max-w-[460px] flex-[1_1_380px] rounded-[24px] border border-white/12 bg-[rgb(12_13_22/0.64)] p-[clamp(24px,3vw,36px)] shadow-[0_60px_120px_-40px_rgb(0_0_0/0.85)] backdrop-blur-[20px]">
          <h1 className="font-serif text-[clamp(40px,4.4vw,54px)] leading-[0.98] tracking-[-0.02em] text-balance">{title}</h1>
          {lead ? <p className="mt-3 text-[16px] leading-relaxed text-mist/75">{lead}</p> : null}
          <div className="mt-7">{children}</div>
        </section>
        {steps ? <NextSteps /> : null}
      </main>
    </div>
  );
}

/** What happens after sign up, played as a loop. Decoration beside the form. */
function NextSteps() {
  const item = "flex items-start gap-3.5 rounded-2xl border border-white/12 bg-[rgb(12_13_22/0.55)] p-4 backdrop-blur-[16px]";
  const num = "min-w-8 flex-none font-serif text-[28px] leading-none text-dawn";
  const chip = "chip rounded-md bg-mist px-[9px] py-1 text-void";
  return (
    <section aria-label="What happens next" className="hidden min-w-0 flex-[1_1_420px] justify-end lg:flex">
      <div className="w-full max-w-[440px]">
        <p className="rise rise-1 inline-block rounded-full bg-void/70 px-3 py-[7px] text-[12px] tracking-[0.22em] text-dawn uppercase">What happens next</p>
        <h2 className="rise rise-2 mt-3.5 font-serif text-[46px] leading-none tracking-[-0.02em] text-balance [text-shadow:0_0_10px_rgb(5_6_11/0.95),0_0_28px_rgb(5_6_11/0.95)]">
          From sign up to your <em className="text-dawn">first drafts.</em>
        </h2>
        <ol className="mt-[30px] flex flex-col gap-2.5">
          <li className={`step-on ${item}`}>
            <span className={num}>01</span>
            <div className="min-w-0 flex-1">
              <b className="text-[15.5px] font-semibold">Paste your product link</b>
              <div aria-hidden="true" className="mt-2.5 flex h-[34px] items-center rounded-lg border border-white/12 bg-white/6 px-[11px] font-mono text-[13px] text-mist/60">
                https://
                <span className="typing inline-block overflow-hidden align-bottom whitespace-nowrap text-mist">ledgerline.app</span>
                <span className="caret ml-px inline-block h-[15px] w-0.5 bg-dawn" />
              </div>
            </div>
          </li>
          <li className={`step-on ${item} [animation-delay:2s]`}>
            <span className={num}>02</span>
            <div className="min-w-0 flex-1">
              <b className="text-[15.5px] font-semibold">Claude reads your site</b>
              <div aria-hidden="true" className="mt-3 h-[5px] overflow-hidden rounded-full bg-white/12">
                <div className="typing h-[5px] max-w-full rounded-full bg-dawn [animation-duration:8s]" />
              </div>
            </div>
          </li>
          <li className={`step-on ${item} [animation-delay:4s]`}>
            <span className={num}>03</span>
            <div className="min-w-0 flex-1">
              <b className="text-[15.5px] font-semibold">Your day by day plan is ready</b>
              <div aria-hidden="true" className="mt-2.5 flex flex-wrap gap-1.5 text-[12px] font-semibold">
                <span className={chip}>X post</span>
                <span className={`${chip} [animation-delay:0.4s]`}>Email to Mia</span>
                <span className={`${chip} [animation-delay:0.8s]`}>Reddit reply</span>
                <span className={`${chip} [animation-delay:1.2s]`}>Newsletter</span>
              </div>
            </div>
          </li>
          <li className={`step-on ${item} [animation-delay:6s]`}>
            <span className={num}>04</span>
            <div className="min-w-0 flex-1">
              <b className="text-[15.5px] font-semibold">Approve your first drafts</b>
              <div aria-hidden="true" className="mt-2.5 flex gap-2 text-[12.5px]">
                <span className="glow-dawn rounded-[7px] bg-dawn px-3 py-1.5 font-bold text-void">Approve</span>
                <span className="rounded-[7px] border border-white/30 px-[11px] py-[5px] font-semibold">Edit</span>
              </div>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}
