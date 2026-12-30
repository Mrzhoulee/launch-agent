"use client";

import { useRef, useState } from "react";
import { pin } from "../coil";

export type ToolLine = { id: string; name: string; does: string };

/** Every tool by name, under the job Ignita does there. Pick one and the ring lights its loop, with the details in the middle. */
export function ToolWall({ groups }: { groups: Array<{ job: string; tools: ToolLine[] }> }) {
  const [at, setAt] = useState(0);
  const names = useRef<Array<HTMLButtonElement | null>>([]);
  const tool = groups.flatMap((g) => g.tools)[at];

  const pick = (i: number) => {
    setAt(i);
    pin(i);
  };

  let first = 0;
  return (
    <div className="mt-10 grid gap-x-14 lg:mt-14 lg:grid-cols-[minmax(0,13fr)_minmax(0,10fr)]">
      <div onPointerLeave={() => pin(null)} className="order-2 border-b border-line lg:order-1">
        {groups.map(({ job, tools }) => {
          const from = first;
          first += tools.length;
          const here = at >= from && at < from + tools.length;
          const onKey = (e: React.KeyboardEvent) => {
            const i = at - from;
            const last = tools.length - 1;
            const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: last }[e.key];
            if (to === undefined || !here) return;
            e.preventDefault();
            const next = from + (to < 0 ? last : to > last ? 0 : to);
            pick(next);
            names.current[next]?.focus();
          };
          return (
            <div key={job} className="border-t border-line py-3 sm:grid sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)] sm:items-baseline sm:gap-x-6">
              <p id={`job-${from}`} className="text-[15.5px] leading-[1.35] text-muted">
                {job}
              </p>
              <div>
                <div role="tablist" aria-labelledby={`job-${from}`} onKeyDown={onKey} className="-mx-2 flex flex-wrap">
                  {tools.map((t, k) => {
                    const i = from + k;
                    return (
                      <button
                        key={t.id}
                        ref={(el) => {
                          names.current[i] = el;
                        }}
                        type="button"
                        role="tab"
                        id={`tool-${t.id}`}
                        aria-selected={i === at}
                        aria-controls="tool-does"
                        tabIndex={i === at || (!here && k === 0) ? 0 : -1}
                        onPointerEnter={(e) => e.pointerType === "mouse" && pick(i)}
                        onFocus={() => pick(i)}
                        onClick={() => pick(i)}
                        className="tool-name d3 px-2 py-1.5 text-[clamp(19px,1.62vw,24px)]"
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
                {/* On a phone the ring is far up the page by now, so the details also show here. */}
                {here && tool ? (
                  <p aria-hidden="true" className="mt-1 mb-1.5 text-[15px] leading-[1.45] lg:hidden">
                    {tool.does}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      <div className="order-1 my-10 grid place-items-center self-start lg:sticky lg:top-[calc(50svh-230px)] lg:order-2 lg:my-0">
        <div data-coil className="grid aspect-square w-[min(100%,480px)] place-items-center">
          <div role="tabpanel" id="tool-does" aria-labelledby={tool ? `tool-${tool.id}` : undefined} className="w-[58%] text-center">
            <p className="d3 text-[clamp(20px,1.9vw,26px)]">{tool?.name}</p>
            <p className="mt-2 text-[13.5px] leading-[1.42] text-muted sm:text-[14.5px]">{tool?.does}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
