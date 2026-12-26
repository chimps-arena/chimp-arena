"use client";

/**
 * The crew that won last week's crew race (see shared/src/crews.ts), for the
 * game: its banners hang in the Arena and the match HUD names it.
 *
 * Asked from the site once when something first needs it, then every ten
 * minutes while the game is open (the answer only changes on Monday). Until
 * it arrives, and whenever the site cannot say, there is no reigning crew and
 * the Arena simply has no banners.
 */
import { useSyncExternalStore } from "react";
import type { CrewWeekEntry, CrewWeekResponse } from "@chimp-arena/shared";

const REFRESH_MS = 10 * 60_000;

let reigning: CrewWeekEntry | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

const same = (a: CrewWeekEntry | null, b: CrewWeekEntry | null) => a?.slug === b?.slug && a?.tag === b?.tag && a?.color === b?.color && a?.name === b?.name;

async function load() {
  try {
    const res = await fetch("/api/crews/week", { cache: "no-store" });
    if (!res.ok) return;
    const body = (await res.json()) as CrewWeekResponse;
    // A failed read keeps what we had: banners must not blink off because of one bad request.
    if (!body.ready || same(body.reigning, reigning)) return;
    reigning = body.reigning;
    listeners.forEach((l) => l());
  } catch {
    /* offline, or the site is restarting: try again at the next round */
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    void load();
    timer = setInterval(load, REFRESH_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const get = () => reigning;
const getServer = () => null;

/** Last week's winning crew, or null (none, or not known yet). */
export function useReigningCrew(): CrewWeekEntry | null {
  return useSyncExternalStore(subscribe, get, getServer);
}
