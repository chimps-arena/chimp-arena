import { describe, expect, it } from "vitest";
import { WORLD_CHUNKS } from "./chunks";
import { ZONE_NAMES, zoneAt } from "./zones";

describe("zoneAt", () => {
  it("covers the whole grid with exactly one zone per chunk", () => {
    for (let cx = 0; cx < WORLD_CHUNKS; cx++) {
      for (let cy = 0; cy < WORLD_CHUNKS; cy++) {
        expect(ZONE_NAMES).toContain(zoneAt(cx, cy));
      }
    }
  });

  it("is deterministic", () => {
    expect(zoneAt(3, 5)).toBe(zoneAt(3, 5));
  });

  it("splits the grid into 4 equal quadrants", () => {
    const half = WORLD_CHUNKS / 2;
    expect(zoneAt(0, 0)).toBe(zoneAt(half - 1, half - 1));
    expect(zoneAt(half, 0)).not.toBe(zoneAt(0, 0));
    expect(zoneAt(0, half)).not.toBe(zoneAt(0, 0));
    expect(zoneAt(half, half)).not.toBe(zoneAt(0, 0));
  });
});
