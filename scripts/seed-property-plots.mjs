/**
 * One-time (re-runnable) placement of every property-market property onto a
 * physical plot in the 3D world. See migration 0032 for why plots are stored
 * rather than computed.
 *
 * Each zone's properties are laid out as a town around the zone's centre -
 * buildings cluster into a settlement and the open ground around it stays
 * free for mining. Every candidate spot is rejected if it would:
 *   - overlap another building (footprints + PLOT_GAP, shared/properties.ts)
 *   - sit on or beside an ore deposit - the SAME deposits the server
 *     generates, via generateChunk(WORLD_SEED, GEN_VERSION, ...)
 *   - crowd the world-centre spawn point
 *   - straddle a steep slope
 * Buildings face their town's centre.
 *
 * Deterministic: the same properties table always produces the same layout.
 * Only ever fills plots that are still NULL - it never moves a placed
 * building (and migration 0032's trigger refuses to move a sold one anyway).
 *
 * Usage (run migration 0032 first):
 *   node --env-file=.env.local --import tsx scripts/seed-property-plots.mjs           # dry run
 *   node --env-file=.env.local --import tsx scripts/seed-property-plots.mjs --write   # apply
 */
import {
  CHUNK_SIZE,
  FOOTPRINT_RADIUS,
  GEN_VERSION,
  PLOT_DEPOSIT_CLEARANCE,
  PLOT_EDGE_MARGIN,
  PLOT_GAP,
  PLOT_SPAWN_CLEARANCE,
  WORLD_CHUNKS,
  WORLD_SEED,
  WORLD_SIZE,
  ZONE_NAMES,
  archetypeFor,
  generateChunk,
  hash32,
  heightAt,
  mulberry32,
  toChunk,
  zoneBounds,
} from "@chimp-arena/shared";

const WRITE = process.argv.includes("--write");
const MAX_ATTEMPTS = 6000;
const MAX_SLOPE_METRES = 3.5;

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing Supabase env - run with: node --env-file=.env.local --import tsx scripts/seed-property-plots.mjs");
  process.exit(1);
}
const headers = { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json" };

const res = await fetch(
  `${url}/rest/v1/properties?select=id,name,zone,type,asset_address,plot_x,plot_z,plot_rotation&order=id`,
  { headers },
);
const rows = await res.json();
if (!res.ok || !Array.isArray(rows)) {
  console.error("Could not read properties - has migration 0032 been run?", rows);
  process.exit(1);
}

// ---- deposits, exactly as the server generates them
const depositCache = new Map();
function depositsNear(x, z) {
  const { cx, cy } = toChunk(x, z);
  const out = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const ncx = cx + dx;
      const ncy = cy + dy;
      if (ncx < 0 || ncy < 0 || ncx >= WORLD_CHUNKS || ncy >= WORLD_CHUNKS) continue;
      const k = `${ncx}_${ncy}`;
      if (!depositCache.has(k)) {
        const chunk = generateChunk(WORLD_SEED, GEN_VERSION, ncx, ncy);
        depositCache.set(
          k,
          chunk.deposits.map((d) => ({ x: ncx * CHUNK_SIZE + d.x, z: ncy * CHUNK_SIZE + d.z })),
        );
      }
      out.push(...depositCache.get(k));
    }
  }
  return out;
}

function slopeAcross(x, z, r) {
  const h = [heightAt(x, z), heightAt(x + r, z), heightAt(x - r, z), heightAt(x, z + r), heightAt(x, z - r)];
  return Math.max(...h) - Math.min(...h);
}

// ---- already-placed buildings are obstacles, never moved
const placed = rows
  .filter((r) => r.plot_x !== null && r.plot_z !== null)
  .map((r) => ({ x: r.plot_x, z: r.plot_z, r: FOOTPRINT_RADIUS[archetypeFor(r.type)] }));

const spawn = { x: WORLD_SIZE / 2, z: WORLD_SIZE / 2 };
const plans = [];
const failures = [];
const skippedZone = [];

for (const zone of ZONE_NAMES) {
  const bounds = zoneBounds(zone);
  const town = { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
  const maxSpread = Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 - PLOT_EDGE_MARGIN;
  const todo = rows.filter((r) => r.zone === zone && r.plot_x === null);

  for (const prop of todo) {
    const r = FOOTPRINT_RADIUS[archetypeFor(prop.type)];
    const rand = mulberry32(hash32(`plot:${prop.id}`));
    let spot = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS && !spot; attempt++) {
      // Start tight around the town centre, widen only as needed.
      const spread = Math.min(maxSpread, 140 + Math.floor(attempt / 400) * 30);
      const angle = rand() * Math.PI * 2;
      const dist = 20 + Math.pow(rand(), 0.75) * spread;
      const x = town.x + Math.cos(angle) * dist;
      const z = town.z + Math.sin(angle) * dist;

      if (
        x - r < bounds.minX + PLOT_EDGE_MARGIN ||
        x + r > bounds.maxX - PLOT_EDGE_MARGIN ||
        z - r < bounds.minZ + PLOT_EDGE_MARGIN ||
        z + r > bounds.maxZ - PLOT_EDGE_MARGIN
      )
        continue;
      if (Math.hypot(x - spawn.x, z - spawn.z) < PLOT_SPAWN_CLEARANCE + r) continue;
      if (placed.some((p) => Math.hypot(x - p.x, z - p.z) < r + p.r + PLOT_GAP)) continue;
      if (depositsNear(x, z).some((d) => Math.hypot(x - d.x, z - d.z) < r + PLOT_DEPOSIT_CLEARANCE)) continue;
      if (slopeAcross(x, z, r) > MAX_SLOPE_METRES) continue;

      const facing = Math.atan2(-(town.x - x), -(town.z - z)) + (rand() - 0.5) * 0.4;
      spot = { x, z, rotation: facing };
    }

    if (!spot) {
      failures.push(prop);
      continue;
    }
    placed.push({ x: spot.x, z: spot.z, r });
    plans.push({ prop, ...spot });
  }
}

for (const row of rows) {
  if (row.plot_x === null && !ZONE_NAMES.includes(row.zone)) skippedZone.push(row);
}

// ---- report
const alreadyPlaced = rows.filter((r) => r.plot_x !== null).length;
console.log(`properties: ${rows.length} | already placed: ${alreadyPlaced} | to place now: ${plans.length}`);
for (const zone of ZONE_NAMES) {
  const n = plans.filter((p) => p.prop.zone === zone).length;
  console.log(`  ${zone.padEnd(16)} ${n} new plots`);
}
for (const p of plans.slice(0, 5)) {
  console.log(
    `  e.g. ${p.prop.id.padEnd(28)} ${archetypeFor(p.prop.type).padEnd(10)} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`,
  );
}
if (failures.length) console.log(`COULD NOT PLACE (${failures.length}):`, failures.map((f) => f.id).join(", "));
if (skippedZone.length)
  console.log(`SKIPPED - zone not on the map (${skippedZone.length}):`, skippedZone.map((s) => `${s.id} [${s.zone}]`).join(", "));

if (!WRITE) {
  console.log("\nDry run - nothing written. Re-run with --write to apply.");
  process.exit(0);
}

let written = 0;
for (const p of plans) {
  // plot_x=is.null guard: never overwrite a plot someone set in the meantime.
  const r = await fetch(`${url}/rest/v1/properties?id=eq.${encodeURIComponent(p.prop.id)}&plot_x=is.null`, {
    method: "PATCH",
    headers: { ...headers, Prefer: "return=representation" },
    body: JSON.stringify({ plot_x: p.x, plot_z: p.z, plot_rotation: p.rotation }),
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) {
    console.log(`  FAIL ${p.prop.id}:`, body);
    continue;
  }
  if (Array.isArray(body) && body.length === 1) written++;
}
console.log(`\nWrote ${written} of ${plans.length} plots.`);
