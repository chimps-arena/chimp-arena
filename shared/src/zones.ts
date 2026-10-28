/**
 * Maps the 3D world's chunk grid onto the 4 zones the existing (2D)
 * property market already uses - "The Belt" / "Astroworld Core" /
 * "Helios Docks" / "Lunar Rim" (see supabase/migrations/0005_property_market.sql
 * and components/land-market.tsx's own zone filter). These are the exact
 * same strings, not a new taxonomy - the point is giving the real property
 * economy a walkable geography, not inventing a parallel one.
 *
 * Provisional layout: the WORLD_CHUNKS x WORLD_CHUNKS grid split into 4
 * equal quadrants, one zone each. Arbitrary which zone sits where for now -
 * nothing in the economy depends on real-world compass directions, just on
 * each zone occupying one quarter of the map consistently.
 */
import { WORLD_CHUNKS } from "./chunks";

export const ZONE_NAMES = ["Astroworld Core", "Helios Docks", "The Belt", "Lunar Rim"] as const;
export type ZoneName = (typeof ZONE_NAMES)[number];

const HALF = WORLD_CHUNKS / 2;

/** Which zone a chunk falls in. Only meaningful for cx/cy within the real
 *  world grid [0, WORLD_CHUNKS) - out-of-range inputs (e.g. in a pure unit
 *  test) still return a zone, just not a meaningful one, since those
 *  coordinates can never occur in real gameplay (inWorldBounds prevents it). */
export function zoneAt(cx: number, cy: number): ZoneName {
  const west = (((cx % WORLD_CHUNKS) + WORLD_CHUNKS) % WORLD_CHUNKS) < HALF;
  const north = (((cy % WORLD_CHUNKS) + WORLD_CHUNKS) % WORLD_CHUNKS) < HALF;
  if (north && west) return "Astroworld Core";
  if (north && !west) return "Helios Docks";
  if (!north && west) return "The Belt";
  return "Lunar Rim";
}

/** A distinct ground tint per zone - the cheapest possible "you've crossed
 *  into a new area" signal before any real terrain/art exists. */
export const ZONE_GROUND_COLOR: Record<ZoneName, string> = {
  "Astroworld Core": "#3a2f55",
  "Helios Docks": "#2f4a55",
  "The Belt": "#4a3a2a",
  "Lunar Rim": "#33384a",
};
