import { describe, expect, it } from "vitest";
import { WORLD_SIZE } from "./movement";
import { ZONE_NAMES } from "./zones";
import { FOOTPRINT_RADIUS, archetypeFor, zoneBounds } from "./properties";

// Every type that exists in the live properties table (checked 2026-10-28).
const LIVE_TYPES = [
  "armory", "array", "beacon", "box", "bunker", "cantina", "club", "dock", "dome", "field",
  "foundry", "fuel_lot", "greenhouse", "hangar", "lab", "loft", "mining_claim", "observatory",
  "outpost", "quarry", "scrapheap", "stall", "station", "tower", "vault", "yard",
];

describe("property placement rules", () => {
  it("gives every live property type a building with a footprint", () => {
    for (const type of LIVE_TYPES) {
      expect(FOOTPRINT_RADIUS[archetypeFor(type)]).toBeGreaterThan(0);
    }
  });

  it("falls back to a block for an unknown type rather than nothing", () => {
    expect(archetypeFor("something_new")).toBe("block");
  });

  it("zone bounds tile the whole world with no overlap", () => {
    let area = 0;
    for (const zone of ZONE_NAMES) {
      const b = zoneBounds(zone);
      expect(b.maxX).toBeGreaterThan(b.minX);
      expect(b.maxZ).toBeGreaterThan(b.minZ);
      area += (b.maxX - b.minX) * (b.maxZ - b.minZ);
    }
    expect(area).toBe(WORLD_SIZE * WORLD_SIZE);
  });
});
