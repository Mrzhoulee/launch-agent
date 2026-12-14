"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const ENDPOINT = "/api/presence";
const EVERY_MS = 60_000;

let tab: string | undefined;

/** One id per browser tab. It survives a reload of that tab. */
function tabId(): string {
  if (tab) return tab;
  try {
    tab = sessionStorage.getItem("ignita_tab") ?? undefined;
    if (!tab) {
      tab = crypto.randomUUID();
      sessionStorage.setItem("ignita_tab", tab);
    }
  } catch {
    tab = crypto.randomUUID();
  }
  return tab;
}

function checkIn() {
  const body = JSON.stringify({
    tabId: tabId(),
    path: location.pathname,
    title: document.title.slice(0, 200),
    visible: document.visibilityState === "visible",
  });
  fetch(ENDPOINT, { method: "POST", body, keepalive: true }).catch(() => {});
}

function goodbye() {
  navigator.sendBeacon(ENDPOINT, JSON.stringify({ tabId: tabId(), gone: true }));
}

/** Tells Ignita this tab is open, which page it shows and whether it is in front. */
export function PresencePing() {
  const pathname = usePathname();

  useEffect(() => {
    let hidden: ReturnType<typeof setTimeout> | undefined;
    const onVisibility = () => {
      clearTimeout(hidden);
      if (document.visibilityState === "visible") checkIn();
      // A closing tab turns hidden right before it says goodbye. Waiting keeps a late check in from bringing it back.
      else hidden = setTimeout(checkIn, 1500);
    };
    const onHide = () => {
      clearTimeout(hidden);
      goodbye();
    };
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) checkIn();
    };
    const timer = setInterval(checkIn, EVERY_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      clearTimeout(hidden);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      // Leaving the signed in app, like signing out.
      goodbye();
    };
  }, []);

  useEffect(() => {
    // Give the new page a moment to set its title.
    const soon = setTimeout(checkIn, 1000);
    return () => clearTimeout(soon);
  }, [pathname]);

  return null;
}
