import { describe, expect, it } from "vitest";
import { buildingCover, shotBlockedAt, type Cover } from "./world-layout";

const wall: Cover = [10, 0, 2, 5];

describe("shotBlockedAt", () => {
  it("stops a shot at the near wall of a building", () => {
    expect(shotBlockedAt({ x: 0, y: 1.4, z: 0 }, { x: 1, y: 0, z: 0 }, [wall], 100)).toBeCloseTo(8);
  });
  it("lets a shot pass over a low building", () => {
    expect(shotBlockedAt({ x: 0, y: 6, z: 0 }, { x: 1, y: 0, z: 0 }, [wall], 100)).toBe(100);
  });
  it("ignores buildings behind or beside the shooter", () => {
    expect(shotBlockedAt({ x: 0, y: 1.4, z: 0 }, { x: -1, y: 0, z: 0 }, [wall], 100)).toBe(100);
    expect(shotBlockedAt({ x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: 1 }, [wall], 100)).toBe(100);
  });
  it("ignores cover beyond the shot's range and cover the shooter stands in", () => {
    expect(shotBlockedAt({ x: 0, y: 1.4, z: 0 }, { x: 1, y: 0, z: 0 }, [wall], 5)).toBe(5);
    expect(shotBlockedAt({ x: 10, y: 1.4, z: 0 }, { x: 1, y: 0, z: 0 }, [wall], 100)).toBe(100);
  });
  it("uses the nearest of several walls", () => {
    expect(shotBlockedAt({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, [wall, [5, 0, 1, 3]], 100)).toBeCloseTo(4);
  });
});

describe("buildingCover", () => {
  const lot = { x: 100, z: 50, ry: 0 };
  it("gives a building a circle most of its lot wide", () => {
    const [x, z, r, h] = buildingCover(lot, "hangar");
    expect([x, z]).toEqual([100, 48.5]);
    expect(r).toBe(5.5);
    expect(h).toBe(8);
  });
  it("gives a field only its survey mast: the rest of the lot is open ground", () => {
    const [, , r, h] = buildingCover(lot, "field");
    expect(r).toBe(1);
    expect(h).toBe(8);
    // A shot across the lot, 3 m to the side of the mast, flies on; one at the mast stops.
    const field = [buildingCover(lot, "field")];
    expect(shotBlockedAt({ x: 103, y: 1.4, z: 30 }, { x: 0, y: 0, z: 1 }, field, 100)).toBe(100);
    expect(shotBlockedAt({ x: 100, y: 1.4, z: 30 }, { x: 0, y: 0, z: 1 }, field, 100)).toBeCloseTo(17.5);
  });
  it("falls back to the usual circle and height for a type it has no entry for", () => {
    const [, , r, h] = buildingCover(lot, "something-new");
    expect(r).toBe(5.5);
    expect(h).toBe(7);
  });
});
