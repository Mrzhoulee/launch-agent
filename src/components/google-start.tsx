"use client";

import { useEffect, useState } from "react";

/** Starts Sign in with Google in one click, with the visitor's time zone so their schedule is right. */
export function GoogleStart({ className, children }: { className?: string; children: React.ReactNode }) {
  const [tz, setTz] = useState("");
  useEffect(() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || ""), []);
  return (
    <a href={`/api/connect/google/signin${tz ? `?tz=${encodeURIComponent(tz)}` : ""}`} data-spark="" className={className}>
      {children}
    </a>
  );
}
