/**
 * How real property-market properties occupy space in the 3D world. Shared
 * so the plot-seeding script (scripts/seed-property-plots.mjs) and the
 * client agree exactly on each building's footprint - the spacing used to
 * place a building and the collision you bump into in-world are the same
 * number by construction.
 *
 * Plots themselves are NOT computed here. They're stored on the property
 * row (migration 0032) and never move once sold: a position derived from
 * code would silently shift whenever world size or zone layout changes,
 * and "your building moved" isn't acceptable for something people paid
 * for. This file only holds the rules the one-time seeding uses.
 */
import { CHUNK_SIZE, WORLD_CHUNKS } from "./chunks";
import { WORLD_SIZE } from "./movement";
import { zoneAt, type ZoneName } from "./zones";

/** The 26 property types collapse onto a handful of building shapes. */
export type BuildingArchetype =
  | "tower"
  | "dome"
  | "hangar"
  | "block"
  | "venue"
  | "industrial"
  | "rig"
  | "field"
  | "outpost";

const TYPE_ARCHETYPE: Record<string, BuildingArchetype> = {
  tower: "tower",
  beacon: "tower",
  array: "tower",
  dome: "dome",
  greenhouse: "dome",
  observatory: "dome",
  hangar: "hangar",
  dock: "hangar",
  yard: "hangar",
  vault: "block",
  bunker: "block",
  armory: "block",
  box: "block",
  loft: "block",
  station: "block",
  lab: "block",
  club: "venue",
  cantina: "venue",
  stall: "venue",
  foundry: "industrial",
  scrapheap: "industrial",
  fuel_lot: "industrial",
  quarry: "industrial",
  mining_claim: "rig",
  field: "field",
  outpost: "outpost",
};

/** Unknown types still get a building - a plain block - rather than nothing. */
export function archetypeFor(type: string): BuildingArchetype {
  return TYPE_ARCHETYPE[type] ?? "block";
}

/** Metres from a plot's centre to the edge of its building. */
export const FOOTPRINT_RADIUS: Record<BuildingArchetype, number> = {
  tower: 5,
  dome: 8,
  hangar: 11,
  block: 7,
  venue: 6,
  industrial: 9,
  rig: 6,
  field: 10,
  outpost: 5,
};

/** Clear ground between two neighbouring buildings' footprints. */
export const PLOT_GAP = 8;
/** Clear ground between a building and any ore deposit. */
export const PLOT_DEPOSIT_CLEARANCE = 4;
/** Keep the spawn point (world centre) open. */
export const PLOT_SPAWN_CLEARANCE = 45;
/** Keep buildings off the very edge of their zone. */
export const PLOT_EDGE_MARGIN = 24;

export interface ZoneBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** World-space rectangle a zone covers, derived from zoneAt over the chunk
 *  grid (so it follows whatever layout zones.ts actually uses). */
export function zoneBounds(zone: ZoneName): ZoneBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let cx = 0; cx < WORLD_CHUNKS; cx++) {
    for (let cy = 0; cy < WORLD_CHUNKS; cy++) {
      if (zoneAt(cx, cy) !== zone) continue;
      minX = Math.min(minX, cx * CHUNK_SIZE);
      maxX = Math.max(maxX, (cx + 1) * CHUNK_SIZE);
      minZ = Math.min(minZ, cy * CHUNK_SIZE);
      maxZ = Math.max(maxZ, (cy + 1) * CHUNK_SIZE);
    }
  }
  return { minX, maxX: Math.min(maxX, WORLD_SIZE), minZ, maxZ: Math.min(maxZ, WORLD_SIZE) };
}
