"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page's data on a timer while the page is open. */
export function RefreshEvery({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
