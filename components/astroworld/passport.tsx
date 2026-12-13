"use client";

/**
 * The Core Passport strip under the chapter tracker: six stamps, one per
 * hand-built Core landmark, the hint for the next one, and the drink in hand.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { passportStore, VENUES } from "./passport-state";

function DrinkChip({ name, colour, until }: { name: string; colour: string; until: number }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)));
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000))), 1000);
    return () => clearInterval(id);
  }, [until]);
  return (
    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-white/80">
      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colour, boxShadow: `0 0 8px ${colour}` }} />
      <span className="font-semibold">{name}</span>
      <span className="ml-auto tabular-nums text-white/50">
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
      </span>
    </div>
  );
}

export function Passport({ open }: { open: boolean }) {
  const p = useSyncExternalStore(passportStore.subscribe, passportStore.get, passportStore.getServer);
  const done = p.stamps.length;
  const next = VENUES.find((v) => !p.stamps.includes(v.id));
  return (
    <div className="border-t border-white/10 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="whitespace-nowrap text-[10px] uppercase tracking-wider text-amber-300">Core Passport</span>
        <span className="flex items-center gap-1" aria-label={`${done} of ${VENUES.length} stamps`}>
          {VENUES.map((v) => (
            <span
              key={v.id}
              title={`${v.name}: ${p.stamps.includes(v.id) ? v.stamp : "not stamped yet"}`}
              className={`h-2.5 w-2.5 rounded-full border ${p.stamps.includes(v.id) ? "border-amber-300 bg-amber-300" : "border-white/30"}`}
            />
          ))}
          <span className="ml-1 text-[11px] text-white/60">
            {done}/{VENUES.length}
          </span>
        </span>
      </div>
      {open &&
        (next ? (
          <p className="mt-1 text-[11px] leading-snug text-white/60">
            <b className="text-white/85">{next.name}:</b> {next.how}
          </p>
        ) : (
          <p className="mt-1 text-[11px] leading-snug text-amber-200">Core Regular: every landmark stamped. They know your face in this town.</p>
        ))}
      {p.drink && <DrinkChip key={p.drink.until} {...p.drink} />}
    </div>
  );
}
