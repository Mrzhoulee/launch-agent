"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  addProspectAction,
  deleteProspectAction,
  markFollowUpSentAction,
  markProspectSentAction,
  polishProspectAction,
  rewriteProspectAction,
  savePitchAction,
  saveProspectAction,
  sendFollowUpAction,
  sendProspectEmailAction,
  setProspectStageAction,
  strengthenProspectAction,
  findCreatorsAction,
  findEmailsAction,
  findInPasteAction,
  findPeopleAction,
  sendPeopleAction,
  suggestSearchesAction,
  wrongPersonAction,
} from "@/app/actions/sales";
import { CHANNEL_INFO, replyChance, wordCount, type ReplyChance } from "@/lib/sales/score";
import { PASTE_MAX, textWithLinks } from "@/lib/sales/paste";
import { WRONG_LABEL } from "@/lib/sales/target";
import { WRONG_REASONS, type LookingFor, type PeopleSearch, type ProspectKind, type ProspectResearch, type SalesChannel, type SalesStage, type SearchSpot } from "@/lib/types";

type Result = { error?: string; message?: string };

function useRunner() {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = (fn: () => Promise<Result>, after?: () => void) =>
    start(async () => {
      setError(null);
      setNote(null);
      try {
        const res = await fn();
        if (res.error) setError(res.error);
        else {
          if (res.message) setNote(res.message);
          after?.();
        }
      } catch {
        setError("That did not finish. Try again.");
      }
    });
  return { busy, error, note, run, setError };
}

function Feedback({ note, error }: { note: string | null; error: string | null }) {
  return (
    <div aria-live="polite">
      {note ? <p className="mt-2 text-[14px] text-go">{note}</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-[14px] text-stop">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setFailed(true);
    }
  };
  return { copied, failed, copy };
}

const WALLED = /(^|[/.])(x\.com|twitter\.com|linkedin\.com|instagram\.com|facebook\.com|threads\.net|threads\.com|tiktok\.com|(?:shopee|lazada)\.(?:co\.|com\.)?[a-z]{2,3})(\/|$)/i;

// Sending everyone to another tool

export function SendPeople({ tools }: { tools: { id: string; name: string }[] }) {
  const { busy, error, note, run } = useRunner();
  const [url, setUrl] = useState<string | null>(null);
  return (
    <div className="rounded-[10px] border border-rule bg-white px-4 py-4 sm:px-5">
      <p className="text-[17px] font-semibold">Send your people to another tool</p>
      <p className="mt-1 text-[13px] leading-relaxed text-slate">Everyone in Sales, with their stage and dates. Send again any time to update them there.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {tools.map((t) => (
          <button
            key={t.id}
            type="button"
            className="btn btn-quiet"
            disabled={busy}
            onClick={() =>
              run(async () => {
                setUrl(null);
                const res = await sendPeopleAction(t.id);
                setUrl(res.url ?? null);
                return res;
              })
            }
          >
            {busy ? "Sending" : `Send to ${t.name}`}
          </button>
        ))}
      </div>
      <Feedback note={note} error={error} />
      {url && note ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[14px] font-medium underline underline-offset-4">
          Open it
        </a>
      ) : null}
    </div>
  );
}

// Adding someone

export function AddProspect({ products, gmail }: { products: { id: string; name: string; hasPitch: boolean }[]; gmail: boolean }) {
  const router = useRouter();
  const [launchId, setLaunchId] = useState(products[0]?.id ?? "");
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const { busy, error, note, run } = useRunner();
  const walled = WALLED.test(link.trim());

  return (
    <form
      className="rounded-[10px] border border-rule bg-white px-4 py-4 sm:px-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addProspectAction({ launchId, name, email, link, notes }),
          () => {
            setLink("");
            setName("");
            setEmail("");
            setNotes("");
            router.push("/app/sales?show=send");
          },
        );
      }}
    >
      <p className="text-[17px] font-semibold">Who do you want to talk to?</p>
      <p className="mt-1 text-[13px] leading-relaxed text-slate">
        Paste their site or profile. Ignita finds their email, Claude writes the email, and it waits in your Queue for your OK.
      </p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-[13px] text-slate">
          Their site or profile
          <input className="field mt-1" value={link} onChange={(e) => setLink(e.target.value)} placeholder="acme.com or x.com/dana" maxLength={500} />
        </label>
        {products.length > 1 ? (
          <label className="text-[13px] text-slate">
            What you are selling them
            <select className="field mt-1" value={launchId} onChange={(e) => setLaunchId(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="text-[13px] text-slate">
          Their name, optional
          <input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dana Lee" maxLength={120} />
        </label>
        <label className="text-[13px] text-slate">
          Their email, optional
          <input className="field mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Ignita finds it" maxLength={254} />
        </label>
      </div>

      <label className="mt-3 block text-[13px] text-slate">
        What you know about them, optional
        <textarea
          className="field mt-1 min-h-20"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={4000}
          placeholder={walled ? "Paste their bio and a recent post. Ignita cannot open X or LinkedIn pages." : "What they posted, what they are building, how you found them."}
        />
      </label>
      {walled ? <p className="mt-1 text-[13px] text-[#8a5a12]">Ignita cannot open that page, so paste their bio, a recent post or what their shop sells above.</p> : null}
      {!gmail ? (
        <p className="mt-2 text-[13px] text-slate">
          Gmail is not connected, so you will copy each email and send it yourself.{" "}
          <Link href="/app/tools" className="font-medium text-ink underline underline-offset-4">
            Connect Gmail
          </Link>{" "}
          to send from here and keep follow ups in the same thread.
        </p>
      ) : null}

      {products.find((p) => p.id === launchId)?.hasPitch ? (
        <p className="mt-2 text-[13px] text-slate">Using your pitch: Claude only writes the line about them. Every other word is yours.</p>
      ) : null}

      <button type="submit" className="btn btn-ink mt-4" disabled={busy || !launchId || (!link.trim() && notes.trim().length < 20)}>
        {busy ? "Finding their email and writing, about a minute" : "Add them"}
      </button>
      <Feedback note={note} error={error} />
    </form>
  );
}

// Your pitch

export function PitchPanel({ products }: { products: { id: string; name: string; pitch: string }[] }) {
  const [launchId, setLaunchId] = useState(products[0]!.id);
  const product = products.find((p) => p.id === launchId) ?? products[0]!;
  const [pitch, setPitch] = useState(product.pitch);
  const { busy, error, note, run } = useRunner();
  const saved = pitch.trim() === product.pitch.trim();

  return (
    <details className="rounded-[10px] border border-rule bg-white px-4 py-3 sm:px-5">
      <summary className="cursor-pointer text-[15px] font-semibold">
        Your pitch, in your own words{product.pitch ? <span className="ml-2 text-[13px] font-normal text-go">On</span> : null}
      </summary>
      <p className="mt-2 text-[13px] leading-relaxed text-slate">
        Write your first message once. Put [about them] where the line about each person goes and [first name] where their name goes. Claude writes only
        that line. Every other word goes out exactly as you wrote it.
      </p>
      {products.length > 1 ? (
        <label className="mt-3 block text-[13px] text-slate">
          Product
          <select
            className="field mt-1"
            value={launchId}
            onChange={(e) => {
              setLaunchId(e.target.value);
              setPitch(products.find((p) => p.id === e.target.value)?.pitch ?? "");
            }}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="mt-3 block text-[13px] text-slate">
        Your pitch
        <textarea
          className="field mt-1 min-h-28"
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
          maxLength={1500}
          placeholder="hey [first name], [about them]. I built (what you made) so (who it is for) can (what changes). want me to (an easy offer)?"
        />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-ink" disabled={busy || saved} onClick={() => run(() => savePitchAction(product.id, pitch))}>
          {busy ? "Saving" : "Save pitch"}
        </button>
        {product.pitch ? (
          <button
            type="button"
            className="btn btn-text"
            disabled={busy}
            onClick={() => {
              setPitch("");
              run(() => savePitchAction(product.id, ""));
            }}
          >
            Turn off
          </button>
        ) : null}
      </div>
      <Feedback note={note} error={error} />
    </details>
  );
}

// Finding people

const SPOT: Record<SearchSpot, string> = {
  x: "X",
  linkedin: "LinkedIn",
  facebook: "Facebook posts",
  facebook_groups: "Facebook groups",
  threads: "Threads",
  youtube: "YouTube",
  instagram: "Instagram",
  hn: "Hacker News",
  bluesky: "Bluesky",
  reddit: "Reddit",
  google: "Google",
  shopee: "Shopee",
  lazada: "Lazada",
  tiktok: "TikTok",
};

const LOOKING: Record<LookingFor, string> = {
  auto: "Let Claude decide",
  people: "People, for their own life",
  businesses: "Businesses",
  both: "People and businesses",
};

export type FindProduct = { id: string; name: string; searches: PeopleSearch[]; looking: LookingFor; who: string };

export function FindPeople({
  products,
  reads,
  places,
  placesPerRun,
  couldAdd,
}: {
  products: FindProduct[];
  reads: string[];
  places: string[];
  placesPerRun: number;
  couldAdd: string[];
}) {
  const [launchId, setLaunchId] = useState(products[0]!.id);
  const product = products.find((p) => p.id === launchId) ?? products[0]!;
  const [looking, setLooking] = useState<LookingFor>(product.looking);
  const [who, setWho] = useState(product.who);
  const [pasted, setPasted] = useState("");
  const { busy, error, note, run } = useRunner();
  const finder = useRunner();
  const paste = useRunner();
  const emails = useRunner();
  const working = busy || finder.busy || paste.busy || emails.busy;
  const others = places.filter((p) => p !== "Facebook groups");

  const findEmails = () => emails.run(() => findEmailsAction());
  const pick = (id: string) => {
    const next = products.find((p) => p.id === id) ?? products[0]!;
    setLaunchId(next.id);
    setLooking(next.looking);
    setWho(next.who);
  };

  return (
    <details open className="rounded-[10px] border border-rule bg-white px-4 py-3 sm:px-5">
      <summary className="cursor-pointer text-[15px] font-semibold">Find people who need it right now</summary>
      <p className="mt-2 text-[13px] leading-relaxed text-slate">
        Claude works out what your users write when they have the problem, reads new posts with those words, and keeps up to 10 people whose own words
        show they need it. You see the quote and the link for each one.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {products.length > 1 ? (
          <label className="text-[13px] text-slate">
            Product
            <select className="field mt-1" value={launchId} onChange={(e) => pick(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="text-[13px] text-slate">
          Who to look for
          <select className="field mt-1" value={looking} onChange={(e) => setLooking(e.target.value as LookingFor)}>
            {(Object.keys(LOOKING) as LookingFor[]).map((l) => (
              <option key={l} value={l}>
                {LOOKING[l]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="mt-3 block text-[13px] text-slate">
        A real user in your own words, optional
        <textarea
          className="field mt-1 min-h-16"
          value={who}
          onChange={(e) => setWho(e.target.value)}
          maxLength={500}
          placeholder="Someone who sleeps through three alarms and was late for work this week."
        />
      </label>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <button
          type="button"
          className="btn btn-ink"
          disabled={working}
          onClick={() =>
            finder.run(async () => {
              const res = await findPeopleAction(product.id, { looking, who });
              if (res.emails) findEmails();
              return res;
            })
          }
        >
          {finder.busy ? "Claude is reading posts, about two minutes" : emails.busy ? "Finding emails, about two minutes" : "Find people for me"}
        </button>
        <button type="button" className="btn btn-quiet" disabled={working} onClick={() => run(() => suggestSearchesAction(product.id))}>
          {busy ? "Claude is picking searches" : product.searches.length ? "Find new searches" : "Find where they are"}
        </button>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-slate">
        Reads {reads.join(", ")} and the open web. Also looks through Facebook groups and the {placesPerRun - 1} sites that fit your product best, out of{" "}
        {others.slice(0, 5).join(", ")} and {others.length - 5} more.
        {couldAdd.length ? (
          <>
            {" "}
            <Link href="/app/tools" className="font-medium text-ink underline underline-offset-4">
              Connect {couldAdd.join(" or ")}
            </Link>{" "}
            to read there too.
          </>
        ) : null}
      </p>
      <Feedback note={finder.note} error={finder.error} />
      <Feedback note={emails.note} error={emails.error} />
      <Feedback note={note} error={error} />
      {product.searches.length ? (
        <ul className="mt-3 grid gap-2">
          {product.searches.map((s) => (
            <li key={s.url} className="rounded-md bg-paper px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[14px] font-semibold">
                  <span className="mr-2 rounded-full bg-white px-2 py-0.5 text-[12px] font-semibold text-slate">{SPOT[s.where]}</span>
                  {s.title}
                </p>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium underline underline-offset-4">
                  Open search
                </a>
              </div>
              <p className="mt-1 text-[13px] text-slate">{s.why}</p>
              <p className="mt-1 font-mono text-[12px] break-all text-ink">{s.query}</p>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 border-t border-rule pt-3">
        <label className="block text-[14px] font-semibold">
          Paste from private Facebook groups, Reddit, TikTok comments or anywhere
          <span className="mt-1 block text-[13px] leading-relaxed font-normal text-slate">
            Claude can only see public Facebook groups, and it cannot search Reddit or Instagram. Open a private group or a search yourself, select the
            posts or comments, copy, and paste them here. Claude picks out the real people and writes to each one.
          </span>
          <textarea
            className="field mt-2 min-h-24 font-normal"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            onPaste={(e) => {
              // Plain text loses the links, so take them from the copied page.
              const html = e.clipboardData.getData("text/html");
              const text = html ? textWithLinks(html) : "";
              if (!text) return;
              e.preventDefault();
              const box = e.currentTarget;
              setPasted((was) => `${was.slice(0, box.selectionStart)}${text}${was.slice(box.selectionEnd)}`.slice(0, PASTE_MAX));
            }}
            maxLength={PASTE_MAX}
            placeholder="Paste posts or comments here"
          />
        </label>
        <button
          type="button"
          className="btn btn-ink mt-2"
          disabled={working || pasted.trim().length < 40}
          onClick={() =>
            paste.run(async () => {
              const res = await findInPasteAction(product.id, pasted);
              if (!res.error) setPasted("");
              if (res.emails) findEmails();
              return res;
            })
          }
        >
          {paste.busy ? "Claude is reading it, about a minute" : "Find the real people"}
        </button>
        <Feedback note={paste.note} error={paste.error} />
      </div>
    </details>
  );
}

/** Finds small creators to pay for a post. Each one lands in To send with their audience size and a first message. */
export function FindCreators({ products }: { products: { id: string; name: string }[] }) {
  const [launchId, setLaunchId] = useState(products[0]!.id);
  const { busy, error, note, run } = useRunner();
  return (
    <details open className="rounded-[10px] border border-rule bg-white px-4 py-3 sm:px-5">
      <summary className="cursor-pointer text-[15px] font-semibold">Find creators to post about it</summary>
      <p className="mt-2 text-[13px] leading-relaxed text-slate">
        Claude searches YouTube, Instagram, X and TikTok for up to 10 small creators your buyers follow. It checks audience sizes where they are
        public, skips anyone it can see is under 1,000 or over 100,000, and writes a message asking what they charge. You send each one.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        {products.length > 1 ? (
          <label className="text-[13px] text-slate">
            Product
            <select className="field mt-1" value={launchId} onChange={(e) => setLaunchId(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="button" className="btn btn-ink" disabled={busy} onClick={() => run(() => findCreatorsAction(launchId))}>
          {busy ? "Claude is searching, two to three minutes" : "Find creators"}
        </button>
      </div>
      <Feedback note={note} error={error} />
    </details>
  );
}

// Reply chance

const LEVEL: Record<ReplyChance["level"], { label: string; text: string; bar: string }> = {
  high: { label: "High", text: "text-go", bar: "bg-go" },
  medium: { label: "Medium", text: "text-[#8a5a12]", bar: "bg-dawn" },
  low: { label: "Low", text: "text-stop", bar: "bg-stop" },
};

function ReplyMeter({ chance, onFix, busy }: { chance: ReplyChance; onFix?: () => void; busy: boolean }) {
  const failing = chance.checks.filter((c) => !c.ok);
  const level = LEVEL[chance.level];
  return (
    <div className="mt-3 rounded-md bg-paper px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold">
          Reply chance: <span className={level.text}>{level.label}</span>
          <span className="num ml-2 text-[13px] font-normal text-slate">
            {chance.checks.length - failing.length} of {chance.checks.length} checks
          </span>
        </p>
        {failing.length && onFix ? (
          <button type="button" className="btn btn-ink" disabled={busy} onClick={onFix}>
            {busy ? "Claude is fixing it" : "Fix the weak spots"}
          </button>
        ) : null}
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-rule" aria-hidden>
        <div className={`h-1.5 rounded-full ${level.bar}`} style={{ width: `${chance.score}%` }} />
      </div>
      <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
        {chance.checks.map((c) => (
          <li key={c.id} className="flex gap-2">
            <span aria-hidden className={`font-semibold ${c.ok ? "text-go" : "text-stop"}`}>
              {c.ok ? "✓" : "✗"}
            </span>
            <span>
              <span className="sr-only">{c.ok ? "Passes: " : "Fails: "}</span>
              {c.label}
              {c.ok ? null : <span className="block text-slate">{c.fix}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// One person

export type ProspectView = {
  id: string;
  name: string;
  email: string;
  link: string;
  channel: SalesChannel;
  channelName: string;
  kind: ProspectKind;
  /** A creator's audience size in plain words. Empty for everyone else. */
  audience: string;
  stage: SalesStage;
  research: ProspectResearch;
  subject: string;
  message: string;
  followUps: string[];
  followUpsSent: number;
  sentLabel: string | null;
  repliedLabel: string | null;
  nextLabel: string | null;
  due: boolean;
  launchName: string | null;
  ownDomain?: string;
  /** The first message can go out through the founder's Gmail. */
  gmail: boolean;
  /** Built from the founder's pitch: Claude only wrote the line about them. */
  fromPitch: boolean;
  /** Where the search for their email stands, in plain words. Empty when there is nothing to say. */
  emailNote: string;
  /** An email to them waits in the Queue. */
  inQueue: boolean;
  /** What they posted, in their own words, when Find people read it. */
  said: string;
};

const FIT: Record<ProspectResearch["fit"], { label: string; cls: string }> = {
  strong: { label: "Strong fit", cls: "bg-go/10 text-go" },
  some: { label: "Possible fit", cls: "bg-dawn/30 text-night" },
  weak: { label: "Weak fit", cls: "bg-stop/10 text-stop" },
};

const deny = "btn btn-text text-stop";

function hostOf(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return link;
  }
}

export function ProspectCard({ p }: { p: ProspectView }) {
  const router = useRouter();
  const [subject, setSubject] = useState(p.subject);
  const [message, setMessage] = useState(p.message);
  const nextIndex = Math.min(p.followUpsSent, 1);
  const [followUp, setFollowUp] = useState(p.followUps[nextIndex] ?? "");
  const [wrong, setWrong] = useState(false);
  const { busy, error, note, run } = useRunner();
  const { copied, failed, copy } = useCopy();

  // Claude rewrote it on the server: show the new text.
  useEffect(() => setSubject(p.subject), [p.subject]);
  useEffect(() => setMessage(p.message), [p.message]);
  const serverFollowUp = p.followUps[nextIndex] ?? "";
  useEffect(() => setFollowUp(serverFollowUp), [serverFollowUp]);

  const chance = useMemo(
    () => replyChance({ channel: p.channel, subject, message, hook: p.research.hook, ownDomain: p.ownDomain }),
    [p.channel, subject, message, p.research.hook, p.ownDomain],
  );
  const draft = { subject, message, followUps: p.followUps.map((f, i) => (i === nextIndex && p.stage === "sent" ? followUp : f)) };
  const dirty = subject !== p.subject || message !== p.message;
  const title = p.name || p.email || hostOf(p.link) || "Someone";
  const fit = FIT[p.research.fit];
  const mailto = `mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
  const words = wordCount(message.replace(/\[[^\]]*\]/g, " "));
  const goWaiting = () => router.push("/app/sales?show=waiting");
  const goTalking = () => router.push("/app/sales?show=talking");

  return (
    <li className={`mb-3 rounded-[10px] border bg-white px-4 py-4 sm:px-5 ${p.due ? "border-[#e0b15c]" : "border-rule"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[16px] font-semibold">
          {title}
          {p.name && p.email ? <span className="ml-2 text-[13px] font-normal text-slate">{p.email}</span> : null}
          {p.kind === "creator" ? (
            <span className="ml-2 text-[13px] font-normal text-slate">
              <span className="rounded-full bg-paper px-2 py-0.5 text-[12px] font-semibold text-ink">Creator</span> {p.audience}
            </span>
          ) : null}
        </p>
        <p className="text-[13px] text-slate">
          {p.channelName}
          {p.launchName ? ` · ${p.launchName}` : ""}
        </p>
      </div>
      {p.inQueue ? (
        <p className="mt-1 text-[13px] font-semibold text-ink">
          Email waiting in your{" "}
          <a href="/app" className="underline">
            Queue
          </a>{" "}
          to approve.
        </p>
      ) : p.emailNote ? (
        <p className="mt-1 text-[13px] text-slate">{p.emailNote}</p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-start gap-x-2 gap-y-1">
        <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap ${fit.cls}`}>{fit.label}</span>
        <span className="min-w-0 flex-1 text-[14px] leading-snug">{p.research.fitReason}</span>
      </div>
      {p.said ? <p className="mt-1.5 border-l-2 border-rule pl-3 text-[14px] leading-snug">{p.said}</p> : null}
      {p.research.hook ? (
        <p className="mt-1.5 text-[13px] text-slate">
          <span className="font-semibold text-ink">Opens with:</span> {p.research.hook}
        </p>
      ) : (
        <p className="mt-1.5 text-[13px] text-[#8a5a12]">No specific detail about them turned up. Add one to your notes and write it again for a better reply chance.</p>
      )}
      {p.research.whyNow ? (
        <p className="mt-1 text-[13px] text-slate">
          <span className="font-semibold text-ink">Why now:</span> {p.research.whyNow}
        </p>
      ) : null}
      <p className="mt-1 text-[12px] text-slate">
        From {p.research.source}
        {p.link ? (
          <>
            {" · "}
            <a href={p.link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
              {p.said ? "Open what they posted" : "Open their page"}
            </a>
          </>
        ) : null}
      </p>

      {p.stage === "draft" ? (
        <div className="mt-4">
          {p.channel === "email" ? (
            <label className="block text-[13px] font-semibold text-slate">
              Subject
              <input className="field mt-1 font-normal text-ink" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} />
            </label>
          ) : null}
          <label className={`block text-[13px] font-semibold text-slate ${p.channel === "email" ? "mt-3" : ""}`}>
            {p.fromPitch ? "First message: your pitch, with Claude's one line about them" : "First message"}
            <textarea
              className="field mt-1 font-normal text-ink"
              rows={Math.min(18, Math.max(6, message.split("\n").length + 2))}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={4000}
            />
          </label>
          <p className={`num mt-1 text-[12px] ${words > CHANNEL_INFO[p.channel].maxWords ? "text-stop" : "text-slate"}`}>
            {words} words. Best under {CHANNEL_INFO[p.channel].maxWords} for {CHANNEL_INFO[p.channel].name}.
          </p>

          <ReplyMeter chance={chance} busy={busy} onFix={p.fromPitch ? undefined : () => run(() => strengthenProspectAction(p.id, { subject, message }))} />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {p.gmail ? (
              <button type="button" className="btn btn-go" disabled={busy || !message.trim() || !subject.trim()} onClick={() => run(() => sendProspectEmailAction(p.id, draft), goWaiting)}>
                {busy ? "Working" : "Send from Gmail"}
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-go" disabled={!message.trim()} onClick={() => copy(p.channel === "email" ? `${subject}\n\n${message}` : message)}>
                  {copied ? "Copied" : "Copy message"}
                </button>
                {p.channel === "email" && p.email ? (
                  <a className="btn btn-quiet" href={mailto}>
                    Open in my email app
                  </a>
                ) : p.link ? (
                  <a className="btn btn-quiet" href={p.link} target="_blank" rel="noopener noreferrer">
                    {p.said ? "Open what they posted" : "Open their profile"}
                  </a>
                ) : null}
                <button type="button" className="btn btn-quiet" disabled={busy || !message.trim()} onClick={() => run(() => markProspectSentAction(p.id, draft), goWaiting)}>
                  I sent it
                </button>
              </>
            )}
            {dirty ? (
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => saveProspectAction(p.id, draft))}>
                Save edits
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-quiet"
              disabled={busy || !message.trim()}
              title="Claude only fixes spacing, typos and punctuation. Your words stay."
              onClick={() => run(() => polishProspectAction(p.id, { subject, message }))}
            >
              Polish
            </button>
            <button type="button" className="btn btn-text" disabled={busy} onClick={() => run(() => rewriteProspectAction(p.id))}>
              Write it again
            </button>
            {p.kind === "creator" ? null : (
              <button type="button" className="btn btn-text" disabled={busy} aria-expanded={wrong} onClick={() => setWrong(!wrong)}>
                Not a real user
              </button>
            )}
            <button type="button" className={deny} disabled={busy} onClick={() => run(() => deleteProspectAction(p.id))}>
              Delete
            </button>
          </div>
          {wrong ? (
            <div className="mt-3 rounded-md bg-paper px-3 py-3">
              <p className="text-[13px] font-semibold">What was wrong? They leave Sales, and the next search learns from it.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {WRONG_REASONS.map((r) => (
                  <button key={r} type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => wrongPersonAction(p.id, r))}>
                    {WRONG_LABEL[r]}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {failed ? <p className="mt-2 text-[13px] text-stop">Copy failed. Select the text and copy it.</p> : null}
        </div>
      ) : null}

      {p.stage === "sent" ? (
        <div className="mt-4">
          <p className="text-[14px]">
            {p.sentLabel}. {p.followUpsSent} of 2 follow ups sent.
          </p>
          {p.nextLabel ? (
            <p className={`mt-1 text-[14px] ${p.due ? "font-semibold text-[#8a5a12]" : "text-slate"}`}>{p.nextLabel}</p>
          ) : (
            <p className="mt-1 text-[14px] text-slate">Both follow ups went out. If they stay quiet, mark them Not now and move on.</p>
          )}
          {p.followUpsSent < 2 ? (
            <div className="mt-3">
              <label className="block text-[13px] font-semibold text-slate">
                Follow up {p.followUpsSent + 1}
                <textarea className="field mt-1 min-h-24 font-normal text-ink" value={followUp} onChange={(e) => setFollowUp(e.target.value)} maxLength={2000} />
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {p.gmail ? (
                  <button type="button" className={`btn ${p.due ? "btn-go" : "btn-quiet"}`} disabled={busy || !followUp.trim()} onClick={() => run(() => sendFollowUpAction(p.id, followUp))}>
                    {busy ? "Working" : p.due ? "Send follow up" : "Send follow up early"}
                  </button>
                ) : (
                  <>
                    <button type="button" className={`btn ${p.due ? "btn-go" : "btn-quiet"}`} disabled={!followUp.trim()} onClick={() => copy(followUp)}>
                      {copied ? "Copied" : "Copy follow up"}
                    </button>
                    <button type="button" className="btn btn-quiet" disabled={busy || !followUp.trim()} onClick={() => run(() => markFollowUpSentAction(p.id, followUp))}>
                      I sent it
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-rule pt-3">
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => setProspectStageAction(p.id, "replied"), goTalking)}>
              They replied
            </button>
            <button type="button" className={deny} disabled={busy} onClick={() => run(() => setProspectStageAction(p.id, "lost"))}>
              Not now
            </button>
          </div>
          <Sent p={p} />
        </div>
      ) : null}

      {p.stage === "replied" || p.stage === "call" ? (
        <div className="mt-4">
          <p className="text-[14px] font-semibold text-go">{p.stage === "call" ? "Call booked." : (p.repliedLabel ?? "They replied.")}</p>
          <p className="mt-1 text-[14px] text-slate">
            {p.stage === "call"
              ? "After the call, mark how it went."
              : "Follow ups stopped. Answer them yourself, or let Claude draft the answer in your Inbox."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {p.stage === "replied" ? (
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => setProspectStageAction(p.id, "call"))}>
                Call booked
              </button>
            ) : null}
            <button type="button" className="btn btn-go" disabled={busy} onClick={() => run(() => setProspectStageAction(p.id, "won"))}>
              {p.kind === "creator" ? "They will post" : "Became a customer"}
            </button>
            <button type="button" className={deny} disabled={busy} onClick={() => run(() => setProspectStageAction(p.id, "lost"))}>
              Not now
            </button>
            {p.stage === "replied" ? (
              <Link href="/app/inbox" className="btn btn-text">
                Open Inbox
              </Link>
            ) : null}
          </div>
          <Sent p={p} />
        </div>
      ) : null}

      {p.stage === "won" || p.stage === "lost" ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className={`text-[14px] font-semibold ${p.stage === "won" ? "text-go" : "text-slate"}`}>{p.stage === "won" ? (p.kind === "creator" ? "They will post." : "Customer.") : "Not now."}</p>
          <button type="button" className="btn btn-text" disabled={busy} onClick={() => run(() => setProspectStageAction(p.id, "reopen"))}>
            Reopen
          </button>
          <button type="button" className={deny} disabled={busy} onClick={() => run(() => deleteProspectAction(p.id))}>
            Delete
          </button>
        </div>
      ) : null}

      <Feedback note={note} error={error} />
    </li>
  );
}

function Sent({ p }: { p: ProspectView }) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-[13px] text-slate">What you sent</summary>
      {p.subject ? <p className="mt-2 text-[14px] font-medium">{p.subject}</p> : null}
      <p className="mt-1 rounded-md bg-paper px-3 py-2 text-[14px] leading-relaxed whitespace-pre-line">{p.message}</p>
      {p.followUps.slice(0, p.followUpsSent).map((f, i) => (
        <div key={i} className="mt-2">
          <p className="text-[12px] text-slate">Follow up {i + 1}</p>
          <p className="mt-1 rounded-md bg-paper px-3 py-2 text-[14px] leading-relaxed whitespace-pre-line">{f}</p>
        </div>
      ))}
    </details>
  );
}

/** Finds an email for everyone in To send. Each one found becomes an email waiting in the Queue. */
export function FindEmails({ toCheck, looking }: { toCheck: number; looking: number }) {
  const { busy, error, note, run } = useRunner();
  if (!toCheck && !looking && !note && !error) return null;
  return (
    <div className="mt-4 rounded-[10px] border border-rule bg-white px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px]">
          {toCheck
            ? `${toCheck} ${toCheck === 1 ? "person needs" : "people need"} an email. Claude finds each public email and puts an email to them in your Queue.`
            : looking
              ? `Looking for ${looking} ${looking === 1 ? "email" : "emails"}. Ignita keeps going in the background.`
              : "Everyone in To send has been checked."}
        </p>
        {toCheck || looking ? (
          <button type="button" className="btn btn-ink" disabled={busy} onClick={() => run(() => findEmailsAction())}>
            {busy ? "Claude is searching, about two minutes" : "Find emails"}
          </button>
        ) : null}
      </div>
      <Feedback note={note} error={error} />
    </div>
  );
}
