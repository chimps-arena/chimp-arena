import { describe, expect, it } from "vitest";
import { heightAt } from "./chunks";

describe("heightAt", () => {
  it("is deterministic", () => {
    expect(heightAt(123.4, -56.7)).toBe(heightAt(123.4, -56.7));
  });

  it("varies with position (not a flat stub anymore)", () => {
    const samples = new Set<number>();
    for (let x = 0; x < 500; x += 10) {
      samples.add(Math.round(heightAt(x, 0) * 1000));
    }
    expect(samples.size).toBeGreaterThan(1);
  });

  it("stays within its configured amplitude", () => {
    for (let x = 0; x < 2048; x += 37) {
      for (let z = 0; z < 2048; z += 53) {
        expect(Math.abs(heightAt(x, z))).toBeLessThanOrEqual(6.01);
      }
    }
  });

  it("changes smoothly, not in sharp per-metre jumps", () => {
    // A real heightmap shouldn't look like static - adjacent metres should
    // differ gently, not swing across most of the amplitude range.
    for (let x = 0; x < 200; x += 1) {
      const a = heightAt(x, 10);
      const b = heightAt(x + 1, 10);
      expect(Math.abs(a - b)).toBeLessThan(1.5);
    }
  });
});
