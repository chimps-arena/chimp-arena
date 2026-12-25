// Runs scripts/meshy-animate.mjs for every character in scripts/character-models.manifest.json.
//
//   node scripts/meshy-animate-all.mjs --check                 what would be sent, and whether each model is fit for it (free)
//   node --env-file=.env.local scripts/meshy-animate-all.mjs   does it: 29 credits a character (5 rig + 8 clips at 3)
//     [--only <id>,<id>]   just these
//     [--set combat]       the animation set (scripts/meshy-clips.json)
//
// For each character it sends the mesh of the rigged file the game model is built from, with the
// skeleton taken out (scripts/transfer-clips.mjs unrig): the clips Meshy makes are carried back
// onto that file's skeleton, which needs the two to be vertex for vertex the same body, and the
// artists' separate plain meshes are not always that (19 of 45 have a different vertex count).
// Before anything is paid for it checks that the file rests as modelled (arms a little out, not
// mid-stride), has pictures, and is small enough for Meshy.
// A character that already has its clips (state.json in MATERIALS/meshy-api/anim/<id>/) is skipped
// by meshy-animate itself, at no cost, so this can be run again after a network drop.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { rigOf, poseAt, skinned } from "./transfer-clips.mjs";

const args = process.argv.slice(2);
const flag = (n, fallback) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : fallback);
const check = args.includes("--check");
const only = flag("--only")?.split(",");
const set = flag("--set", "combat");
const manifest = JSON.parse(readFileSync("scripts/character-models.manifest.json", "utf8"));
const RAW = join(process.env.MESHY_RAW_DIR ?? join(homedir(), "OneDrive", "Desktop", "MATERIALS", "meshy-api"), "anim");

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

/** Is this rigged file fit to send? Its resting mesh must be the mesh as modelled: every vertex where the skeleton's bind says it is. */
async function inspect(riggedPath) {
  const doc = await io.read(riggedPath);
  const root = doc.getRoot();
  const rig = rigOf(doc);
  const posed = skinned(rig, poseAt(rig, null, 0));
  const pos = rig.prim.getAttribute("POSITION");
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 1; i < posed.length; i += 3) {
    lo = Math.min(lo, posed[i]);
    hi = Math.max(hi, posed[i]);
  }
  // As modelled, the posed mesh is the raw mesh moved as one piece. Fit that one move (size and place) and see what is left.
  const raw = new Float64Array(posed.length);
  const el = [];
  let rlo = Infinity;
  let rhi = -Infinity;
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, el);
    raw.set(el, i * 3);
    rlo = Math.min(rlo, el[1]);
    rhi = Math.max(rhi, el[1]);
  }
  const k = (hi - lo) / (rhi - rlo);
  const off = [0, 0, 0];
  for (let i = 0; i < raw.length; i++) off[i % 3] += (posed[i] - raw[i] * k) / (raw.length / 3);
  let worst = 0;
  for (let i = 0; i < raw.length; i += 3) worst = Math.max(worst, Math.hypot(posed[i] - raw[i] * k - off[0], posed[i + 1] - raw[i + 1] * k - off[1], posed[i + 2] - raw[i + 2] * k - off[2]));
  let tris = 0;
  for (const p of root.listMeshes().flatMap((m) => m.listPrimitives())) tris += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  return { joints: rig.joints.length, gap: worst / (hi - lo), tris, textured: root.listTextures().length > 0, meshes: root.listMeshes().length };
}

let ready = 0;
let done = 0;
const problems = [];
for (const [id, rel] of Object.entries(manifest.models)) {
  if (only && !only.includes(id)) continue;
  const has = existsSync(join(RAW, id, "state.json")) && existsSync(join(RAW, id, "anim.glb"));
  const src = join(manifest.sourceDir, rel);
  const facts = await inspect(src);
  let verdict = "ok";
  if (facts.gap > 0.02) verdict = `the file does not rest as modelled (vertices up to ${(facts.gap * 100).toFixed(1)}% of its height from where the mesh has them)`;
  else if (!facts.textured) verdict = "no pictures (Meshy needs a textured model)";
  else if (facts.tris > 380000) verdict = `${facts.tris} triangles (Meshy takes at most 380,000)`;
  console.log(`${verdict === "ok" ? (has ? "HAVE " : "READY") : "STOP "} ${id.padEnd(32)} ${facts.joints} joints, ${Math.round(facts.tris)} triangles${verdict === "ok" ? "" : `  <- ${verdict}`}`);
  if (verdict !== "ok") {
    problems.push(id);
    continue;
  }
  ready++;
  if (check) continue;
  const run = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "meshy-animate.mjs"), id, "--src", src, "--set", set], { stdio: ["ignore", "inherit", "pipe"], env: process.env });
  if (run.status !== 0) {
    console.log(`  FAILED ${id}: ${String(run.stderr).split("\n").filter((l) => l && !/GLib|VipsInterpretation/.test(l)).slice(0, 3).join(" / ")}`);
    problems.push(id);
  } else done++;
}
console.log(`\n${ready} fit to send${check ? "" : `, ${done} done`}${problems.length ? `; not done: ${problems.join(", ")}` : ""}`);
