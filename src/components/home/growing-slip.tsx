"use client";

import { useEffect, useRef, useState } from "react";
import { SLIP_PARTS } from "./slip-parts";

/** The slip beside the steps. It grows by one part for each step that reaches the middle of the window. */
export function GrowingSlip() {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(1);

  useEffect(() => {
    const steps = Array.from(ref.current?.closest("section")?.querySelectorAll<HTMLElement>("[data-step]") ?? []);
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    for (const el of steps) seen.observe(el);
    return () => seen.disconnect();
  }, []);

  return (
    <div ref={ref} aria-hidden="true" className="slip w-[min(440px,100%)]">
      {SLIP_PARTS.map((Part, i) => (
        <div key={i} className="slip-part" data-on={step > i}>
          <div>
            <Part />
          </div>
        </div>
      ))}
    </div>
  );
}
