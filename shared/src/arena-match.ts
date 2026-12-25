/**
 * Arena matches - the rules the client (what you see) and the ArenaRoom
 * server (what counts) both read, so the two can't drift apart.
 *
 * A match is a free-for-all inside the Gladiator Arena: up to 8 fighters,
 * everyone else in the room watches. Free entry, no prizes (founders'
 * decision, 2026-12-10: status and bragging rights only until counsel
 * clears anything more).
 */
import { ARENA, ARENA_SEGMENTS, ARENA_WALL_HEIGHT, arenaGate, type Cover } from "./world-layout";

export const ARENA_MATCH = {
  /** Fighters in one match. */
  maxFighters: 8,
  /** A match starts once this many fighters are in the ring. */
  minFighters: 2,
  /** Fighters plus spectators one room holds. */
  seats: 32,
  /** Warm-up before the fight, with everyone at their spawn. */
  countdownMs: 10_000,
  /** A match ends at the time limit or when someone reaches killTarget. */
  liveMs: 4 * 60_000,
  killTarget: 20,
  /** How long the results stay up before the next match. */
  resultsMs: 12_000,
  /** Shorter than the open world's: a match keeps moving. */
  respawnMs: 2000,
  /**
   * A fighter who has just joined can't be hurt, or picked by a bot, while
   * their game is still loading the ring: until their client says it is
   * showing the match (ARENA_READY), and for this long at the very most.
   * The room publishes the figure in its state as `shieldMs`.
   */
  loadShieldMs: 12_000,
  /** After that message: a moment to look around before anyone can hurt them. */
  readyGraceMs: 1500,
  /** The shield also ends once they fire, or have walked this many metres from where they were put. */
  shieldLeash: 2,
} as const;

/**
 * Client -> server, no payload: the match is on my screen now (the loading
 * screen has lifted).
 *
 * Only ever sent to a room whose state says it shields new fighters
 * (`shieldMs` above zero). A room drops any player who sends a message it has
 * no handler for, and the site and the game server are released separately:
 * for a while one is newer than the other, and a newer game must not get
 * every player thrown out of an older room.
 */
export const ARENA_READY = "ready";

/** "" outside a match room (the open world). */
export type ArenaPhase = "" | "waiting" | "countdown" | "live" | "results";

/** Client -> server join options for the "arena" room. */
export interface ArenaJoinOptions {
  name?: string;
  skin?: string;
  /** Watch only: never take a fighter's place. */
  spectate?: boolean;
  /** The signed-in player's pass from the site (see crews.ts). */
  pass?: string;
}

/* --------------------------------- the ring --------------------------------- */

export type ArenaPieceKind = "core" | "pillar" | "crate" | "wall";

/** One piece of cover on the arena floor, relative to nothing: world coordinates. */
export interface ArenaPiece {
  kind: ArenaPieceKind;
  x: number;
  z: number;
  /** Heading of a wall's long side. */
  ry: number;
  /** The cylinders that stop walking and bullets for this piece. */
  covers: Cover[];
}

const CORE = { r: 3.2, h: 3.4 };
const PILLAR = { ring: 13, r: 1.5, h: 4.2 };
const WALL = { ring: 20, r: 1.5, h: 2.7, step: 2.6 };
/** Low enough to shoot over standing, high enough to hide behind crouched. */
const CRATE = { ring: 27, r: 1.9, h: 1.3 };
export const ARENA_PIECE_SIZE = { CORE, PILLAR, WALL, CRATE } as const;

const at = (angle: number, ring: number) => ({ x: ARENA.x + Math.sin(angle) * ring, z: ARENA.z + Math.cos(angle) * ring });

/**
 * The cover layout: a block in the middle, four tall pillars, four short
 * walls and eight low crates. Symmetrical, so no spawn is better than
 * another.
 */
export function arenaPieces(): ArenaPiece[] {
  const out: ArenaPiece[] = [{ kind: "core", x: ARENA.x, z: ARENA.z, ry: 0, covers: [[ARENA.x, ARENA.z, CORE.r, CORE.h]] }];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const p = at(a, PILLAR.ring);
    out.push({ kind: "pillar", ...p, ry: a, covers: [[p.x, p.z, PILLAR.r, PILLAR.h]] });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const p = at(a, WALL.ring);
    // A wall runs across the line from its spawn to the middle: three cylinders side by side.
    const tx = Math.cos(a);
    const tz = -Math.sin(a);
    out.push({
      kind: "wall",
      ...p,
      ry: a,
      covers: [-1, 0, 1].map((k): Cover => [p.x + tx * WALL.step * k, p.z + tz * WALL.step * k, WALL.r, WALL.h]),
    });
  }
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    const p = at(a, CRATE.ring);
    out.push({ kind: "crate", ...p, ry: a, covers: [[p.x, p.z, CRATE.r, CRATE.h]] });
  }
  return out;
}

/** During a match the four gates are shut: the same cylinders as the wall. */
export function arenaGateCovers(): Cover[] {
  const out: Cover[] = [];
  const seg = (2 * Math.PI * ARENA.radius) / ARENA_SEGMENTS;
  for (let i = 0; i < ARENA_SEGMENTS; i++) {
    if (!arenaGate(i)) continue;
    const a = (i / ARENA_SEGMENTS) * Math.PI * 2;
    for (const off of [-0.25, 0.25]) {
      const b = a + (off * 2 * Math.PI) / ARENA_SEGMENTS;
      out.push([ARENA.x + Math.sin(b) * ARENA.radius, ARENA.z + Math.cos(b) * ARENA.radius, seg * 0.32, ARENA_WALL_HEIGHT]);
    }
  }
  return out;
}

/** Everything extra that blocks walking and bullets in a match room. */
export function arenaMatchCovers(): Cover[] {
  return [...arenaPieces().flatMap((p) => p.covers), ...arenaGateCovers()];
}

/** Fighters must stay this far inside the wall line (the server checks it). */
export const ARENA_FLOOR_MARGIN = 0.8;

export function onArenaFloor(x: number, z: number): boolean {
  return Math.hypot(x - ARENA.x, z - ARENA.z) <= ARENA.radius - ARENA_FLOOR_MARGIN;
}

/** True when (x, z) is inside a piece of cover, with `slack` metres forgiven. */
export function insideCover(x: number, z: number, covers: readonly Cover[], slack = 0.25): boolean {
  for (const [cx, cz, r] of covers) {
    if (Math.hypot(x - cx, z - cz) < r - slack) return true;
  }
  return false;
}

/* --------------------------------- spawns --------------------------------- */

const SPAWN_RING = 36;

/** Eight spawn points around the ring, each facing the middle. */
export function arenaSpawns(): { x: number; z: number; ry: number }[] {
  return Array.from({ length: ARENA_MATCH.maxFighters }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return { ...at(a, SPAWN_RING), ry: a + Math.PI };
  });
}

/**
 * Where to bring a fighter back: the spawn furthest from every living
 * opponent, so nobody appears in front of a rifle.
 */
export function safestSpawn(others: readonly { x: number; z: number }[], rnd: () => number = Math.random): { x: number; z: number; ry: number } {
  const spawns = arenaSpawns();
  if (others.length === 0) return spawns[Math.floor(rnd() * spawns.length)];
  let best = spawns[0];
  let bestDist = -1;
  for (const s of spawns) {
    let nearest = Infinity;
    for (const o of others) nearest = Math.min(nearest, Math.hypot(o.x - s.x, o.z - s.z));
    if (nearest > bestDist) {
      bestDist = nearest;
      best = s;
    }
  }
  return best;
}

/* -------------------------------- standings -------------------------------- */

export interface Standing {
  id: string;
  name: string;
  crewTag?: string;
  crewColor?: string;
  /** Played by the server, not a person. */
  bot?: boolean;
  kills: number;
  deaths: number;
}

/** Most kills first; fewer deaths breaks a tie; then name, so the order never flickers. */
export function rankStandings(rows: readonly Standing[]): Standing[] {
  return [...rows].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
}

/* ------------------------------ weekly event ------------------------------ */

/** Tournaments: Saturdays at 15:00 UTC (founders' decision, 2026-12-10). */
export const EVENT_UTC = { day: 6, hour: 15 } as const;
/** How long the "event is on now" banner stays up after the start. */
export const EVENT_WINDOW_MS = 2 * 60 * 60_000;

/** Start of this week's event if it is running now, else of the next one. */
export function eventStart(now: number): number {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), EVENT_UTC.hour);
  const daysAhead = (EVENT_UTC.day - d.getUTCDay() + 7) % 7;
  let next = start + daysAhead * 86_400_000;
  if (next + EVENT_WINDOW_MS <= now) next += 7 * 86_400_000;
  return next;
}

export function eventOnNow(now: number): boolean {
  const start = eventStart(now);
  return now >= start && now < start + EVENT_WINDOW_MS;
}
