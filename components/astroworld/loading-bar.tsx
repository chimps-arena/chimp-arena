"use client";

import { useEffect, useState } from "react";
import { loadCount, resetLoadCount } from "./scene-ready";
import { SlowNote } from "./slow-note";

/** The share of the bar that the files fill. */
const FILES_SHARE = 0.9;

/**
 * How far a loading screen is: a bar that fills as the place's files arrive,
 * and after a few seconds a line saying a slow connection is why.
 *
 * The files are found as the loading goes (a model's pictures are only known
 * once the model is in), so the total grows while the bar fills. `expect` is
 * roughly how many a place asks for: without it the first file to finish
 * would read as "all done". The bar never runs backwards, and it keeps its
 * last tenth for what follows the files (the scene being drawn for the first
 * time), filling only as the screen lifts.
 *
 * Mount one per way in (a `key` per trip), so each starts empty.
 */
export function LoadingBar({ up, expect }: { up: boolean; expect: number }) {
  const [part, setPart] = useState(0);
  useEffect(() => {
    if (!up) return;
    resetLoadCount();
    const timer = setInterval(() => {
      const { asked, finished } = loadCount();
      if (asked > 0) setPart((was) => Math.max(was, Math.min(FILES_SHARE, (finished / Math.max(asked, expect)) * FILES_SHARE)));
    }, 150);
    return () => clearInterval(timer);
  }, [up, expect]);
  const shown = up ? part : 1;
  return (
    <div className="flex flex-col items-center">
      <div
        role="progressbar"
        aria-label="Loading"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(shown * 100)}
        className={`h-1 w-44 overflow-hidden rounded-full bg-white/10 transition-opacity duration-300 ${shown > 0 ? "opacity-100" : "opacity-0"}`}
      >
        <div className="h-full rounded-full bg-violet-300 transition-[width] duration-300 ease-out" style={{ width: `${Math.max(3, shown * 100)}%` }} />
      </div>
      {up && <SlowNote afterMs={7000}>Still loading. A slow connection takes longer the first time; the next visit is much quicker.</SlowNote>}
    </div>
  );
}
