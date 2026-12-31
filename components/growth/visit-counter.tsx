"use client";

import { useEffect } from "react";

/** Set in this tab's own storage once the visit has been sent, so moving around the site does not send it again. */
const SENT = "astro-visit-sent";
/** The team's own pages are not visits. */
const TEAM_PAGE = /^\/(devlog|admin)(\/|$)/;

/**
 * Counts this visit (app/api/visit), once per browser tab. Mounted once in the
 * root layout. It sets no cookie and sends nothing about the visitor: the
 * server works out an anonymous code for the day by itself. It waits until the
 * page has nothing better to do, and it can never get in a visitor's way.
 */
export function VisitCounter() {
  useEffect(() => {
    const send = () => {
      try {
        if (TEAM_PAGE.test(window.location.pathname)) return;
        try {
          if (window.sessionStorage.getItem(SENT)) return;
          window.sessionStorage.setItem(SENT, "1");
        } catch {
          // Storage is blocked (some private windows). Send anyway: the server counts a visitor once a day however often it hears.
        }
        void fetch("/api/visit", { method: "POST", keepalive: true }).catch(() => {});
      } catch {
        // Never the visitor's problem.
      }
    };
    if (typeof requestIdleCallback === "function") {
      const idle = requestIdleCallback(send, { timeout: 5000 });
      return () => cancelIdleCallback(idle);
    }
    // Some browsers (Safari) have no idle callback: a short wait does the same job.
    const timer = setTimeout(send, 2000);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
