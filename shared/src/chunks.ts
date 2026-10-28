/**
 * Chunk-space constants and conversions. 1 unit = 1 metre, Y-up, per the
 * team conventions doc (Chalk, A2) - matches the terrain-chunk size Chalk's
 * proof assets (A6) are built against.
 */
import { hash32, mulberry32 } from "./rng";

/** Metres per chunk side. */
export const CHUNK_SIZE = 256;

/** The one world's generation inputs. Shared (not private to the server)
 *  because anything that has to agree with where deposits really are -
 *  e.g. the property-plot seeding script, which must not build on top of
 *  one - needs the exact same inputs generateChunk gets server-side.
 *  Still a placeholder: real per-world seeding is a later persistence task. */
export const WORLD_SEED = 1234;
export const GEN_VERSION = 1;

/** The world is a fixed grid of chunks. Was 8x8 (matching B5's subscription
 *  radius note), shrunk to 4x4 (2026-10-28) - at MAX_SPEED_MPS's human
 *  walking pace, an 8x8 world made each zone ~1024m across, over 2 minutes
 *  of continuous movement to cross - effectively untestable. Still 4 real
 *  zones, still room to grow back up once B5's real chunk streaming and more
 *  actual content exist to fill it - placeholder size, not a design limit. */
export const WORLD_CHUNKS = 4;

export interface ChunkCoord {
  cx: number;
  cy: number;
}

/** World-space (x, z) -> the chunk it falls in. */
export function toChunk(x: number, z: number): ChunkCoord {
  return { cx: Math.floor(x / CHUNK_SIZE), cy: Math.floor(z / CHUNK_SIZE) };
}

/**
 * Real terrain generation (replaces the old flat stub - same signature, so
 * every existing caller picks this up for free). Gentle rolling hills via
 * fractal value noise: a smoothly-interpolated lattice of deterministic
 * per-point heights (built on hash32/mulberry32, same primitives
 * generateChunk.ts already uses), summed across a few octaves for natural-
 * looking variation instead of one uniform wave size.
 *
 * Not seeded per-world yet (TERRAIN_SEED is a fixed constant, matching
 * MiningRoom's own hardcoded WORLD_SEED placeholder) - real per-world
 * terrain seeding is the same later (persistence) task that applies to
 * WORLD_SEED. Amplitude/frequency are placeholders pending real
 * playtesting, same as every other world-feel number in this project.
 */
const TERRAIN_SEED = 7331;
/** Exported so the client can normalise height into colour bands. */
export const TERRAIN_AMPLITUDE = 6; // metres, peak-to-zero
const TERRAIN_BASE_FREQUENCY = 1 / 48; // one full noise cell per ~48m
const TERRAIN_OCTAVES = 3;

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Deterministic pseudo-random height at an integer lattice point, in [-1, 1]. */
function latticeHeight(ix: number, iz: number): number {
  const h = hash32(`${TERRAIN_SEED}:${ix}:${iz}`);
  return mulberry32(h)() * 2 - 1;
}

/** Smoothly-interpolated 2D value noise, roughly in [-1, 1]. */
function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);
  const h00 = latticeHeight(ix, iz);
  const h10 = latticeHeight(ix + 1, iz);
  const h01 = latticeHeight(ix, iz + 1);
  const h11 = latticeHeight(ix + 1, iz + 1);
  const top = h00 + (h10 - h00) * fx;
  const bottom = h01 + (h11 - h01) * fx;
  return top + (bottom - top) * fz;
}

/** Terrain height at a world position - the one function both the
 *  heightmap mesh and anything that needs to sit on the ground (players,
 *  deposits) call, so they can never disagree about where "the ground" is. */
export function heightAt(x: number, z: number): number {
  let total = 0;
  let amplitude = 1;
  let frequency = TERRAIN_BASE_FREQUENCY;
  let maxAmplitude = 0;
  for (let o = 0; o < TERRAIN_OCTAVES; o++) {
    total += valueNoise2D(x * frequency, z * frequency) * amplitude;
    maxAmplitude += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return (total / maxAmplitude) * TERRAIN_AMPLITUDE;
}
