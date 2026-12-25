"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * A line that appears only once a wait has gone on for `afterMs`. Loading
 * screens use it to say that a long wait is known about and why, so a player
 * on a slow connection is not left guessing whether the game has stopped.
 * Kept free of anything heavy: the page shows it while the game itself is
 * still downloading.
 */
export function SlowNote({ afterMs = 8000, children }: { afterMs?: number; children: ReactNode }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), afterMs);
    return () => clearTimeout(t);
  }, [afterMs]);
  return late ? <div className="mx-auto mt-3 max-w-64 text-center text-[11px] leading-snug text-white/55">{children}</div> : null;
}
