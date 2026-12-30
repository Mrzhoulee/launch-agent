"use client";

import { useRef, useState } from "react";
import { pin } from "../coil";

export type ToolLine = { id: string; name: string; does: string };

/** Every tool by name. Pick one and the ring lights its loop, with what Ignita does there written in the middle. */
export function ToolWall({ tools }: { tools: ToolLine[] }) {
  const [at, setAt] = useState(0);
  const names = useRef<Array<HTMLButtonElement | null>>([]);
  const tool = tools[at];

  const pick = (i: number) => {
    setAt(i);
    pin(i);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const last = tools.length - 1;
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = to < 0 ? last : to > last ? 0 : to;
    pick(next);
    names.current[next]?.focus();
  };

  return (
    <div className="mt-10 grid items-center gap-x-10 gap-y-8 lg:mt-14 lg:grid-cols-[minmax(0,13fr)_minmax(0,11fr)]">
      <div role="tablist" aria-label="Tools" onKeyDown={onKey} onPointerLeave={() => pin(null)} className="order-2 -mx-2 flex flex-wrap gap-y-1 lg:order-1 lg:-mx-3">
        {tools.map((t, i) => (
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
            tabIndex={i === at ? 0 : -1}
            onPointerEnter={(e) => e.pointerType === "mouse" && pick(i)}
            onFocus={() => pick(i)}
            onClick={() => pick(i)}
            className="tool-name d3 px-[0.34em] py-1 text-[clamp(22px,2.5vw,36px)]"
          >
            {t.name}
          </button>
        ))}
      </div>
      <div className="order-1 my-10 grid place-items-center lg:order-2 lg:my-0">
        <div data-coil className="grid aspect-square w-[min(100%,500px)] place-items-center">
          <div role="tabpanel" id="tool-does" aria-labelledby={tool ? `tool-${tool.id}` : undefined} className="w-[58%] text-center">
            <p className="d3 text-[clamp(20px,1.9vw,26px)]">{tool?.name}</p>
            <p className="mt-2 text-[13.5px] leading-[1.42] text-muted sm:text-[14.5px]">{tool?.does}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
