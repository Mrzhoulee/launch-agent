"use client";

import { useEffect, useRef, useState } from "react";
import { nightGone } from "../coil";

/** Hours from 10 PM to 10 AM. */
const HOURS = 12;
const hourAt = (gone: number) => ((9 + gone) % 12) + 1;

/** The clock in the middle of the dial. Scrolling through the night turns it from 10 PM to 10 AM, then the sun takes its place. */
export function NightClock() {
  const ref = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(0);

  useEffect(() => {
    const section = ref.current?.closest("section");
    if (!section) return;
    const read = () => {
      const r = section.getBoundingClientRect();
      const H = window.innerHeight;
      setGone(Math.round(nightGone(r.top, r.height, H) * HOURS));
      // In as it reaches the dial, out as the sun comes up.
      const shown = Math.min(1 - r.top / (H * 0.26), 1 - (H - r.bottom) / (H * 0.24));
      if (ref.current) ref.current.style.opacity = String(Math.max(0, Math.min(1, shown)));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, []);

  const hour = hourAt(gone);
  // Quiet hours are 10 PM to 7 AM unless someone changes them.
  const note = gone < 9 ? "Quiet hours. Nothing goes out." : gone < HOURS ? "Quiet hours are over." : "The message to Mia goes out.";
  return (
    <div ref={ref} className="grid gap-5 text-center">
      <h2 id="overnight" className="text-[clamp(17px,1.5vw,21px)] font-semibold">
        You close the laptop.
      </h2>
      <p className="sr-only">Quiet hours run from 10 PM to 7 AM. At 10:00 AM the message goes out.</p>
      <div aria-hidden="true">
        <p className={`clock d1 ${hour < 10 ? "clock-short" : ""}`}>
          <span className="clock-hour">
            {/* One long strip of hours, so it always rolls forward, past 12 as well. */}
            <span className="clock-strip" style={{ transform: `translateY(${-gone}em)` }}>
              {Array.from({ length: HOURS + 1 }, (_, i) => (
                <span key={i}>{hourAt(i)}</span>
              ))}
            </span>
          </span>
          :00
          <span className="ml-[0.14em]">{gone < 2 ? "PM" : "AM"}</span>
        </p>
        <p className="mt-3 text-[clamp(15px,1.3vw,18px)] text-muted">{note}</p>
      </div>
    </div>
  );
}
