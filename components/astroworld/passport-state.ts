/**
 * The Core Passport: one thing to do at each hand-built Core landmark, each
 * earning a stamp. Like story progress it is kept per browser (localStorage)
 * until players have accounts in the game. No rewards are attached: XP or
 * items for stamps are a founders' decision and would be granted by the server.
 *
 * Also holds two short-lived effects started from venue dialogue: the drink
 * you last ordered, and a shout-out running on the Marketing Station marquee.
 */
import { characterById } from "@chimp-arena/shared";
import { sfx } from "./audio";

export type VenueId = "cantina" | "lounge" | "club" | "loft" | "box" | "station";

/** The six stamps, in the order they are shown. `how` is the hint until it is earned. */
export const VENUES: { id: VenueId; name: string; stamp: string; how: string }[] = [
  { id: "cantina", name: "Neon Cantina", stamp: "Signed the guest stool", how: "Ask Deezy Chimp for the marker." },
  { id: "lounge", name: "Gravity Well Lounge", stamp: "Drank under the lamps", how: "Order a Zero-G drink from Eva." },
  { id: "club", name: "Founders Club II", stamp: "On the list", how: "Get Lucian to vouch, then ask Danny." },
  { id: "loft", name: "Loft L09", stamp: "Approved by Astrokitty", how: "Ask Alisa if you can meet the cat." },
  { id: "box", name: "The Box", stamp: "Tagged the wall", how: "Ask Sneako for a can." },
  { id: "station", name: "Marketing Station", stamp: "Went out live", how: "Ask Ella for a shout-out." },
];

export interface PassportState {
  stamps: VenueId[];
  /** Lucian has vouched for you at the club. */
  vouched: boolean;
  /** The drink in your hand and when it runs out (ms since epoch). Not saved. */
  drink: { name: string; colour: string; until: number } | null;
  /** A shout-out running on the station's marquee. Not saved. */
  shout: { name: string; until: number } | null;
}

const KEY = "astroworld:passport:v1";
const FRESH: PassportState = { stamps: [], vouched: false, drink: null, shout: null };

function load(): PassportState {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (raw) {
      const saved = JSON.parse(raw) as Partial<PassportState>;
      const known = new Set(VENUES.map((v) => v.id));
      return { ...FRESH, stamps: (saved.stamps ?? []).filter((s) => known.has(s)), vouched: !!saved.vouched };
    }
  } catch {
    /* private mode or bad data */
  }
  return FRESH;
}

let state: PassportState | null = null;
const subs = new Set<() => void>();

function set(next: PassportState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ stamps: next.stamps, vouched: next.vouched }));
  } catch {
    /* private mode */
  }
  subs.forEach((cb) => cb());
}

export const passportStore = {
  get: (): PassportState => (state ??= load()),
  getServer: (): PassportState => FRESH,
  subscribe: (cb: () => void) => {
    subs.add(cb);
    return () => void subs.delete(cb);
  },
};

export const hasStamp = (id: VenueId) => passportStore.get().stamps.includes(id);
export const isVouched = () => passportStore.get().vouched;

/** Earn a venue's stamp (once). */
export function stamp(id: VenueId) {
  const s = passportStore.get();
  if (s.stamps.includes(id)) return;
  set({ ...s, stamps: [...s.stamps, id] });
  sfx.objective();
}

export function vouch() {
  const s = passportStore.get();
  if (!s.vouched) set({ ...s, vouched: true });
}

let drinkTimer: ReturnType<typeof setTimeout> | undefined;
/** Order a drink: it shows on the passport for `seconds`. */
export function orderDrink(name: string, colour: string, seconds = 90) {
  set({ ...passportStore.get(), drink: { name, colour, until: Date.now() + seconds * 1000 } });
  clearTimeout(drinkTimer);
  drinkTimer = setTimeout(() => set({ ...passportStore.get(), drink: null }), seconds * 1000);
}

/** The name on the player's current character (their skin), for shout-outs. */
function myCharacterName(): string {
  try {
    return characterById(localStorage.getItem("astroworld:skin") ?? undefined)?.name ?? "A NEW ARRIVAL";
  } catch {
    return "A NEW ARRIVAL";
  }
}

let shoutTimer: ReturnType<typeof setTimeout> | undefined;
/** Put the player's character name on the Marketing Station marquee for `seconds`. */
export function shoutOut(seconds = 75) {
  set({ ...passportStore.get(), shout: { name: myCharacterName(), until: Date.now() + seconds * 1000 } });
  clearTimeout(shoutTimer);
  shoutTimer = setTimeout(() => set({ ...passportStore.get(), shout: null }), seconds * 1000);
}

// Dev QA only (scripts/astroworld-snapshot.mjs): window.__passport.stamp("loft"), .shoutOut(), .orderDrink(...).
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
  (window as unknown as { __passport?: unknown }).__passport = { stamp, vouch, orderDrink, shoutOut };
}
