"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { askClaudeAction, clearClaudeAction } from "@/app/actions/workspace";
import { LinkedText } from "@/components/linked-text";
import { PlanLinks } from "@/components/plan-links";

export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; changes: string[] };

const SUGGESTIONS = [
  "Set up a launch for our new analytics dashboard on the 20th. It is for finance leads and we want 300 trials.",
  "What is left before our next launch?",
  "Move the launch a week later and tell me what moved.",
  "Add a webinar two days after launch for everyone who signed up.",
  "Mark the press kit and pricing items as done.",
  "Draft everything coming up now.",
];

/** Talk to Claude, who reads and changes your launches with tools. */
export function ClaudeChat({ initial, enabled }: { initial: ChatMessage[]; enabled: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, busy]);

  const send = (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    setError(null);
    setInput("");
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", content: message, changes: [] }]);
    start(async () => {
      const res = await askClaudeAction(message);
      if (res.error) {
        setError(res.error);
        return;
      }
      setMessages((m) => [...m, { id: `reply-${Date.now()}`, role: "assistant", content: res.reply ?? "", changes: res.changes ?? [] }]);
    });
  };

  return (
    <div className="flex min-h-[60dvh] flex-col">
      <div className="flex-1 space-y-6">
        {messages.length === 0 ? (
          <div>
            <p className="text-[15px] text-slate">Try one of these:</p>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    disabled={!enabled || busy}
                    onClick={() => send(s)}
                    className="h-full w-full rounded-md border border-rule bg-white px-3 py-2.5 text-left text-[14px] leading-snug hover:border-slate disabled:opacity-60"
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={m.role === "user" ? "ml-auto max-w-[85%] rounded-[12px] bg-ink px-4 py-3 text-white" : "max-w-[90%]"}>
              {m.role === "assistant" ? <p className="mb-1 text-[13px] font-semibold text-slate">Claude</p> : null}
              <p className="text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                <LinkedText text={m.content} />
              </p>
              {m.changes.length ? (
                <ul className="mt-3 space-y-1 border-l-2 border-go pl-3">
                  {m.changes.map((c, i) => (
                    <li key={i} className="text-[14px] text-go">
                      {c}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))
        )}
        {busy ? <p className="text-[14px] text-slate">Claude is working on it...</p> : null}
        {error ? (
          <p role="alert" className="text-[14px] text-stop">
            <PlanLinks text={error} />
          </p>
        ) : null}
        <div ref={end} />
      </div>

      <form
        className="sticky bottom-0 mt-8 flex flex-col gap-2 border-t border-rule bg-paper pt-4 pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <label htmlFor="ask" className="sr-only">
          Ask Claude
        </label>
        <textarea
          id="ask"
          className="field min-h-20"
          placeholder={enabled ? "Tell Claude what you need for your launch" : "Add ANTHROPIC_API_KEY to talk to Claude"}
          value={input}
          disabled={!enabled}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-slate">Claude plans and drafts. You approve what goes out.</span>
          <div className="flex gap-2">
            {messages.length ? (
              <button
                type="button"
                className="btn btn-text"
                disabled={busy}
                onClick={() =>
                  start(async () => {
                    await clearClaudeAction();
                    setMessages([]);
                  })
                }
              >
                Clear
              </button>
            ) : null}
            <button type="submit" className="btn btn-ink" disabled={!enabled || busy || !input.trim()}>
              Send
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
