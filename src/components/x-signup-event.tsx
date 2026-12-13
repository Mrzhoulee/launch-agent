"use client";

import { useEffect } from "react";
import { SIGNUP_COOKIE, X_SIGNUP_EVENT } from "@/lib/x-pixel";

type Twq = (...args: unknown[]) => void;

/** Reports a new sign up to the X Pixel once, right after the account is created. */
export function XSignupEvent() {
  useEffect(() => {
    if (!document.cookie.split("; ").includes(`${SIGNUP_COOKIE}=1`)) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = () => {
      const twq = (window as Window & { twq?: Twq }).twq;
      if (twq) twq("event", X_SIGNUP_EVENT, {});
      // The pixel loads after the page. Wait up to 5 seconds for it, then give up.
      else if (++tries < 20) {
        timer = setTimeout(send, 250);
        return;
      }
      document.cookie = `${SIGNUP_COOKIE}=; Max-Age=0; path=/`;
    };
    send();
    return () => clearTimeout(timer);
  }, []);
  return null;
}
