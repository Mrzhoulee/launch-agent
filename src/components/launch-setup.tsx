"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { createFromSetupAction, readSetupAction, toolOptionsAction } from "@/app/actions/launches";
import { scanAction } from "@/app/actions/scan";
import type { QuickStart } from "@/lib/agent/quickstart";
import { planTools } from "@/lib/integrations/focus";
import { LAUNCH_TYPE_INFO } from "@/lib/launch-types";
import type { IntegrationId, LaunchType, ProductBrief, ScanReport } from "@/lib/types";
import { toolGroups, type ToolOption } from "./launch-form";
import { ScanReportView } from "./scan-report";
import { toolColorByCategory } from "./tool-colors";

type Situation = { id: string; label: string; hint?: string; type: LaunchType; date: boolean };

/** What people come to Ignita for, each with the launch type it becomes and whether it has a date. */
const SITUATIONS: Situation[] = [
  { id: "new", label: "Launching something new", type: "product", date: true },
  { id: "relaunch", label: "Relaunching a live product", hint: "Like coming back to Product Hunt with a new version", type: "relaunch", date: true },
  { id: "producthunt", label: "Launching on Product Hunt", type: "product", date: true },
  { id: "growth", label: "Getting more users", hint: "Already live, no launch day", type: "growth", date: false },
  { id: "customers", label: "Finding customers to sell to", hint: "Already live, reach the people who need it", type: "growth", date: false },
  { id: "update", label: "Shipping a big update", type: "feature", date: true },
  { id: "app", label: "Releasing a mobile app", type: "app", date: true },
  { id: "event", label: "Hosting an event or webinar", type: "event", date: true },
  { id: "funding", label: "Announcing funding", type: "funding", date: true },
];

const STEP_NAMES = ["Your link", "Your situation", "Date", "Claude's read", "Tools"];

type Read = { key: string; setup: QuickStart; brief: ProductBrief | null };

export function LaunchSetup({ tools: firstTools, today, defaultDate }: { tools: ToolOption[]; today: string; defaultDate: string }) {
  const [step, setStep] = useState(1);
  const [link, setLink] = useState("");
  const [situationId, setSituationId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [skipDate, setSkipDate] = useState(false);
  const [read, setRead] = useState<Read | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [product, setProduct] = useState("");
  const [audience, setAudience] = useState("");
  const [goal, setGoal] = useState("");
  const [voice, setVoice] = useState("");
  const [tools, setTools] = useState(firstTools);
  const [picked, setPicked] = useState<Set<IntegrationId>>(new Set());
  const [createError, setCreateError] = useState<string | null>(null);
  const [scan, setScan] = useState<{ link: string; id?: string; report?: ScanReport; error?: string } | null>(null);
  const [scanning, startScan] = useTransition();
  const [reading, startRead] = useTransition();
  const [creating, startCreate] = useTransition();

  const situation = SITUATIONS.find((s) => s.id === situationId) ?? null;
  const hasDateStep = situation ? situation.date : true;
  // A situation without a date starts today; with only their own words, the date is optional.
  const sentDate = situation && !situation.date ? "" : !situation && skipDate ? "" : date;
  // Ticked, but the plan has to wait for a connection.
  const waiting = new Set(planTools([...picked], (id) => tools.find((t) => t.id === id)?.state ?? "off").left);
  const keyFor = (d: string) => JSON.stringify([link.trim(), situationId, notes.trim(), d]);

  // Coming back from connecting a tool in the other tab shows it as connected, and keeps their ticks.
  useEffect(() => {
    if (step !== 5) return;
    const refreshTools = () => {
      toolOptionsAction()
        .then((next) => {
          // A focus tool connected just now is ticked, because that is why they connected it.
          const before = new Set(tools.filter((t) => t.ready).map((t) => t.id));
          const fresh = next.filter((t) => t.checked && !before.has(t.id)).map((t) => t.id);
          if (fresh.length) setPicked((prev) => new Set([...prev, ...fresh]));
          setTools(next);
        })
        .catch(() => {});
    };
    window.addEventListener("focus", refreshTools);
    return () => window.removeEventListener("focus", refreshTools);
  }, [step, tools]);

  /** Claude reads the page with the date they gave, or none: "" means none. */
  function runRead(d: string) {
    setReadError(null);
    // The scan report runs beside the read, once per link.
    const scanLink = link.trim();
    if (scanLink && scan?.link !== scanLink) {
      setScan({ link: scanLink });
      startScan(async () => {
        try {
          const res = await scanAction(scanLink);
          setScan({ link: scanLink, id: res.id, report: res.report, error: res.error });
        } catch {
          setScan({ link: scanLink, error: "The scan failed. Try again later from the homepage." });
        }
      });
    }
    startRead(async () => {
      const res = await readSetupAction({ link, notes, situation: situation?.label ?? "", type: situation?.type ?? "", date: d });
      if (res.error || !res.setup) {
        setReadError(res.error ?? "Claude could not read your product.");
        return;
      }
      const s = res.setup;
      setRead({ key: keyFor(d), setup: s, brief: res.brief ?? null });
      setName(s.name);
      setProduct(s.product);
      setAudience(s.audience);
      setGoal(s.goal);
      const open = new Set(tools.filter((t) => !t.locked).map((t) => t.id));
      const next = new Set(s.channels.filter((c) => open.has(c)));
      if (situationId === "producthunt" && open.has("product_hunt")) next.add("product_hunt");
      if (next.size === 0) for (const t of tools) if (t.checked) next.add(t.id);
      setPicked(next);
    });
  }

  /** Step 4, reading again only when what they gave has changed since the last read. */
  function enterRead(d: string) {
    setStep(4);
    if (!read || read.key !== keyFor(d)) runRead(d);
  }

  function create() {
    if (!read) return;
    setCreateError(null);
    startCreate(async () => {
      const res = await createFromSetupAction({
        name,
        type: read.setup.type,
        product,
        audience,
        goal,
        launchDate: read.setup.launchDate,
        link: read.setup.link,
        channels: [...picked],
        brief: read.brief,
        voice,
      });
      if (res?.error) setCreateError(res.error);
    });
  }

  function toggle(id: IntegrationId) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const back = (to: number) => (
    <button type="button" className="text-[14px] text-slate underline underline-offset-2" onClick={() => setStep(to)} disabled={reading || creating}>
      Back
    </button>
  );

  return (
    <section className="mt-6 rounded-[12px] border border-rule bg-white p-5 sm:p-7">
      <p className="text-[13px] font-medium tracking-[0.12em] text-slate uppercase">
        Step {step} of 5 · {STEP_NAMES[step - 1]}
      </p>

      {step === 1 ? (
        <div className="mt-4">
          <label htmlFor="setupLink" className="block text-[20px] font-semibold">
            What&apos;s your product&apos;s link?
          </label>
          <p className="mt-1 text-[14px] text-slate">Claude reads this page to learn your product.</p>
          <input
            id="setupLink"
            type="text"
            inputMode="url"
            autoComplete="url"
            className="field mt-3"
            placeholder="https://yourproduct.com"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && link.trim()) setStep(2);
            }}
            maxLength={2000}
            autoFocus
          />
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button type="button" className="btn btn-ink" disabled={!link.trim()} onClick={() => setStep(2)}>
              Continue
            </button>
            <Link href="/app/launches/new?manual=1" className="text-[14px] text-slate underline underline-offset-2">
              Prefer the full form?
            </Link>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="mt-4">
          <h2 className="text-[20px] font-semibold">What are you using Ignita for?</h2>
          <p className="mt-1 text-[14px] text-slate">Pick the closest one, or tell Claude in your own words.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {SITUATIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={situationId === s.id}
                onClick={() => setSituationId(situationId === s.id ? null : s.id)}
                className={`rounded-md border bg-white px-4 py-3 text-left ${situationId === s.id ? "border-ink" : "border-rule hover:border-slate"}`}
              >
                <span className="block text-[15px] font-medium">{s.label}</span>
                {s.hint ? <span className="mt-0.5 block text-[13px] text-slate">{s.hint}</span> : null}
              </button>
            ))}
          </div>
          <label htmlFor="setupNotes" className="mt-5 block text-[15px] font-semibold">
            Or tell Claude in your own words <span className="font-normal text-slate">(optional with a pick above)</span>
          </label>
          <textarea
            id="setupNotes"
            className="field mt-2 min-h-20"
            placeholder="We're relaunching our habit app on Product Hunt next month with a new AI coach. Goal is 300 signups."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
          />
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button type="button" className="btn btn-ink" disabled={!situation && notes.trim().length < 10} onClick={() => (hasDateStep ? setStep(3) : enterRead(""))}>
              Continue
            </button>
            {back(1)}
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="mt-4">
          <label htmlFor="setupDate" className="block text-[20px] font-semibold">
            {situation?.type === "event" ? "When is the event?" : "When is it?"}
          </label>
          <p className="mt-1 text-[14px] text-slate">{situation ? "Claude plans the days around it." : "Optional. Skip it if there's no date."}</p>
          <input id="setupDate" type="date" className="field num mt-3 max-w-[220px]" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button
              type="button"
              className="btn btn-ink"
              disabled={!date || date < today}
              onClick={() => {
                setSkipDate(false);
                enterRead(date);
              }}
            >
              Continue
            </button>
            {!situation ? (
              <button
                type="button"
                className="text-[14px] text-slate underline underline-offset-2"
                onClick={() => {
                  setSkipDate(true);
                  enterRead("");
                }}
              >
                Skip
              </button>
            ) : null}
            {back(2)}
          </div>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="mt-4">
          {reading ? (
            <div role="status">
              <h2 className="text-[20px] font-semibold">Claude is reading your site</h2>
              <p className="mt-1 text-[14px] text-slate">This takes about 20 seconds.</p>
            </div>
          ) : readError || !read ? (
            <div>
              <h2 className="text-[20px] font-semibold">Claude couldn&apos;t finish reading</h2>
              <p role="alert" className="mt-2 text-[14px] text-stop">
                {readError ?? "Something went wrong. Try again."}
              </p>
              <label htmlFor="setupRetryNotes" className="mt-4 block text-[15px] font-semibold">
                Tell Claude about your product
              </label>
              <textarea
                id="setupRetryNotes"
                className="field mt-2 min-h-20"
                placeholder="What it does, who it's for, and anything your site doesn't say."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={2000}
              />
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <button type="button" className="btn btn-ink" onClick={() => runRead(sentDate)}>
                  Try again
                </button>
                {back(hasDateStep ? 3 : 2)}
              </div>
            </div>
          ) : (
            <div>
              <h2 className="text-[20px] font-semibold">Here&apos;s what Claude learned</h2>
              {read.brief ? (
                <div className="mt-3 space-y-2 text-[15px] leading-relaxed">
                  <p>{read.brief.summary}</p>
                  {read.brief.features.length ? (
                    <ul className="flex flex-wrap gap-1.5">
                      {read.brief.features.map((f) => (
                        <li key={f} className="rounded-full border border-rule px-2.5 py-0.5 text-[13px]">
                          {f}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {read.brief.pricing ? <p className="text-[14px] text-slate">Pricing: {read.brief.pricing}</p> : null}
                </div>
              ) : (
                <p className="mt-2 text-[14px] text-slate">Claude couldn&apos;t read your site, so this comes from what you wrote.</p>
              )}
              {read.brief && (read.brief.gaps.length || read.brief.thin) ? (
                <div className="mt-4 rounded-md bg-dawn/15 px-4 py-3">
                  <p className="text-[14px] font-semibold">Not clear on your page</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[14px] leading-relaxed">
                    {read.brief.thin ? <li>The page has very little text Claude can read. It may load its content with JavaScript.</li> : null}
                    {read.brief.gaps.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {scan && link.trim() === scan.link ? (
                <div className="mt-5 rounded-[10px] border border-rule bg-white px-4 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-[17px] font-semibold">Your product scan</h3>
                    {scan.id ? (
                      <a href={`/scan/${scan.id}`} target="_blank" rel="noopener noreferrer" className="text-[14px] text-ink underline underline-offset-4">
                        Open the full report
                      </a>
                    ) : null}
                  </div>
                  {scanning || (!scan.report && !scan.error) ? (
                    <p role="status" className="mt-2 text-[14px] text-slate">
                      Claude is scoring your product. You can carry on while it finishes.
                    </p>
                  ) : scan.report ? (
                    <div className="mt-3">
                      <ScanReportView report={scan.report} compact />
                    </div>
                  ) : (
                    <p className="mt-2 text-[14px] text-slate">{scan.error}</p>
                  )}
                </div>
              ) : null}

              <p className="mt-5 text-[14px] text-slate">
                {LAUNCH_TYPE_INFO[read.setup.type].label}
                {" · "}
                {read.setup.type === "growth" ? `Starts ${read.setup.launchDate === today ? "today" : read.setup.launchDate}` : read.setup.launchDate}
              </p>

              <div className="mt-4 space-y-5">
                <div>
                  <label htmlFor="setupName" className="block text-[15px] font-semibold">
                    Launch name
                  </label>
                  <input id="setupName" className="field mt-2" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
                </div>
                <div>
                  <label htmlFor="setupProduct" className="block text-[15px] font-semibold">
                    What you&apos;re launching
                  </label>
                  <p className="mt-0.5 text-[13px] text-slate">Check this in your own words. Every post and message Claude writes only says what&apos;s here.</p>
                  <textarea id="setupProduct" className="field mt-2 min-h-20" value={product} onChange={(e) => setProduct(e.target.value)} maxLength={1000} />
                </div>
                <div>
                  <label htmlFor="setupAudience" className="block text-[15px] font-semibold">
                    Who it&apos;s for
                  </label>
                  <input id="setupAudience" className="field mt-2" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={500} />
                </div>
                <div>
                  <label htmlFor="setupGoal" className="block text-[15px] font-semibold">
                    Goal
                  </label>
                  <p className="mt-0.5 text-[13px] text-slate">Put a number in it and Ignita tracks it.</p>
                  <input id="setupGoal" className="field mt-2" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="300 signups in the first week" maxLength={500} />
                </div>
                <div>
                  <label htmlFor="setupVoice" className="block text-[15px] font-semibold">
                    Voice
                  </label>
                  <p className="mt-0.5 text-[13px] text-slate">Optional. How Claude should sound in this launch&apos;s posts and messages.</p>
                  <input id="setupVoice" className="field mt-2" value={voice} onChange={(e) => setVoice(e.target.value)} placeholder="Write in Thai. Friendly and polite." maxLength={500} />
                </div>
              </div>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button type="button" className="btn btn-ink" disabled={!name.trim() || !product.trim() || !audience.trim() || !goal.trim()} onClick={() => setStep(5)}>
                  Continue
                </button>
                {back(hasDateStep ? 3 : 2)}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {step === 5 ? (
        <div className="mt-4">
          <h2 className="text-[20px] font-semibold">Where should Claude work?</h2>
          <p className="mt-1 text-[14px] text-slate">
            Claude ticked the tools that are ready and fit your product. It writes for connected tools, so connect the ones where your people are. Connect opens in a new tab, so nothing here is lost.
          </p>
          {toolGroups(tools).map((group) => (
            <div key={group.title} className="mt-5">
              <h3 className="text-[14px] font-semibold">{group.title}</h3>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {group.tools.map((tool) => (
                  <li key={tool.id}>
                    <div className={`flex h-full items-start gap-3 rounded-md border bg-white px-3 py-2.5 ${picked.has(tool.id) ? "border-ink" : "border-rule"} ${tool.locked ? "opacity-60" : ""}`}>
                      <input
                        id={`tool-${tool.id}`}
                        type="checkbox"
                        disabled={tool.locked}
                        checked={!tool.locked && picked.has(tool.id)}
                        onChange={() => toggle(tool.id)}
                        className="mt-1 size-4 accent-[var(--color-ink)]"
                      />
                      <label htmlFor={`tool-${tool.id}`} className={tool.locked ? "cursor-not-allowed" : "cursor-pointer"}>
                        <span className="flex items-center gap-1.5 text-[15px] font-medium">
                          <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: toolColorByCategory(tool.category) }} />
                          {tool.name}
                        </span>
                        <span className="block text-[13px] text-slate">{waiting.has(tool.id) ? "Left out of the plan until you connect it" : tool.status}</span>
                      </label>
                      {tool.needsConnect ? (
                        <a href="/app/tools" target="_blank" rel="noopener noreferrer" className="ml-auto shrink-0 text-[13px] font-medium underline underline-offset-2">
                          Connect
                        </a>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {createError ? (
            <p role="alert" className="mt-4 text-[14px] text-stop">
              {createError}
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button type="button" className="btn btn-ink" disabled={picked.size === 0 || creating} onClick={create}>
              {creating ? "Opening your launch" : "Create my plan"}
            </button>
            {creating ? null : back(4)}
          </div>
        </div>
      ) : null}
    </section>
  );
}
