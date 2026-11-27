"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Counts one page view per page (devlog #20). No cookies - see app/api/v. */
export function VisitBeacon() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    const body = JSON.stringify({ p: pathname });
    try {
      if (!navigator.sendBeacon?.("/api/v", body)) {
        void fetch("/api/v", { method: "POST", body, keepalive: true }).catch(() => {});
      }
    } catch {
      // never matters to the visitor
    }
  }, [pathname]);
  return null;
}
