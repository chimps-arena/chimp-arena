import { describe, expect, it } from "vitest";
import {
  ARENA_MATCH,
  arenaMatchCovers,
  arenaPieces,
  arenaSpawns,
  eventOnNow,
  eventStart,
  insideCover,
  onArenaFloor,
  rankStandings,
  safestSpawn,
} from "./arena-match";
import { ARENA, arenaCovers } from "./world-layout";
import { positionAt, recordSample, rewindFor, MAX_REWIND_MS, VIEW_DELAY_MS, type PosSample } from "./lag";

describe("arena match layout", () => {
  it("has a spawn for every fighter, on the floor and clear of all cover", () => {
    const spawns = arenaSpawns();
    expect(spawns).toHaveLength(ARENA_MATCH.maxFighters);
    const covers = [...arenaMatchCovers(), ...arenaCovers()];
    for (const s of spawns) {
      expect(onArenaFloor(s.x, s.z)).toBe(true);
      // a fighter's body (0.5 m) fits with room to spare
      expect(insideCover(s.x, s.z, covers, -1.5)).toBe(false);
    }
  });

  it("keeps every piece of cover inside the ring", () => {
    for (const p of arenaPieces()) for (const [x, z, r] of p.covers) expect(Math.hypot(x - ARENA.x, z - ARENA.z) + r).toBeLessThan(ARENA.radius - 4);
  });

  it("shuts the gates: the wall plus the gate covers leave no way out", () => {
    const ring = [...arenaCovers(), ...arenaMatchCovers()];
    for (let i = 0; i < 720; i++) {
      const a = (i / 720) * Math.PI * 2;
      const x = ARENA.x + Math.sin(a) * ARENA.radius;
      const z = ARENA.z + Math.cos(a) * ARENA.radius;
      expect(insideCover(x, z, ring, 0)).toBe(true);
    }
  });

  it("brings a fighter back at the spawn furthest from the others", () => {
    const spawns = arenaSpawns();
    const got = safestSpawn([spawns[0]]);
    expect(got).toEqual(spawns[4]); // straight across the ring
  });

  it("ranks by kills, then fewer deaths", () => {
    const rows = [
      { id: "a", name: "A", kills: 3, deaths: 5 },
      { id: "b", name: "B", kills: 7, deaths: 9 },
      { id: "c", name: "C", kills: 3, deaths: 1 },
    ];
    expect(rankStandings(rows).map((r) => r.id)).toEqual(["b", "c", "a"]);
  });
});

describe("weekly event (Saturday 15:00 UTC)", () => {
  const sat = Date.UTC(2026, 11, 19, 15); // Saturday 19 December 2026
  it("points at the coming Saturday", () => {
    expect(eventStart(Date.UTC(2026, 11, 17, 9))).toBe(sat);
    expect(eventStart(Date.UTC(2026, 11, 19, 14, 59))).toBe(sat);
  });
  it("is on for two hours from the start, then points at next week", () => {
    expect(eventOnNow(sat)).toBe(true);
    expect(eventOnNow(sat + 119 * 60_000)).toBe(true);
    expect(eventOnNow(sat + 120 * 60_000)).toBe(false);
    expect(eventStart(sat + 120 * 60_000)).toBe(sat + 7 * 86_400_000);
    expect(eventOnNow(sat - 1)).toBe(false);
  });
});

describe("lag compensation", () => {
  const s = (t: number, x: number, crouch = false): PosSample => ({ t, x, y: 0, z: 0, crouch });

  it("does not rewind until the connection has been measured, and never past the cap", () => {
    expect(rewindFor(0)).toBe(0);
    expect(rewindFor(40)).toBe(40 + VIEW_DELAY_MS);
    expect(rewindFor(5000)).toBe(MAX_REWIND_MS);
  });

  it("finds the position between two samples", () => {
    const h = [s(1000, 0), s(1100, 10)];
    expect(positionAt(h, 1050)!.x).toBeCloseTo(5);
    expect(positionAt(h, 900)!.x).toBe(0);
    expect(positionAt(h, 2000)!.x).toBe(10);
    expect(positionAt([], 1)).toBeNull();
  });

  it("keeps about a second of history", () => {
    const h: PosSample[] = [];
    for (let t = 0; t <= 3000; t += 100) recordSample(h, s(t, t));
    expect(h[h.length - 1].t).toBe(3000);
    expect(h[0].t).toBe(2000);
    // still answers for the oldest moment it promises
    expect(positionAt(h, 2050)!.x).toBeCloseTo(2050);
  });
});
