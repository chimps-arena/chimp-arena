import { describe, expect, it } from "vitest";
import { groundHeight } from "./terrain";
import { LANDMARKS, landmarkCovers } from "./landmarks";
import { shotBlockedAt } from "./world-layout";

describe("landmarks", () => {
  it("each landmark is solid: a shot straight through its middle stops at it", () => {
    const covers = landmarkCovers();
    for (const l of LANDMARKS) {
      // Fire level, from 60 m west, 3 m above the ground at the landmark.
      const y = groundHeight(l.x, l.z) + 3;
      const t = shotBlockedAt({ x: l.x - 60, y, z: l.z }, { x: 1, y: 0, z: 0 }, covers, 200);
      expect(t, l.id).toBeLessThan(60);
    }
  });

  it("a shot passing well clear of every landmark is not stopped", () => {
    const covers = landmarkCovers();
    for (const l of LANDMARKS) {
      const y = groundHeight(l.x, l.z) + 3;
      expect(shotBlockedAt({ x: l.x - 60, y, z: l.z + 70 }, { x: 1, y: 0, z: 0 }, covers, 120), l.id).toBe(120);
    }
  });
});
