// Turns Meshy's rigged remake into web-size files.
//   node scripts/meshy-character-build.mjs <anim dir> <full-detail .glb> <out dir> <id> [--calm near,far] [--cape | --coat | --robe [--steps 0.5]]
// <anim dir> is what meshy-animate.mjs left (anim.glb, anim-2.glb, ..., walking.glb, running.glb,
// state.json): every clip in it goes into the result under its game name.
// Meshy rigs a copy with 1024 px pictures; the same texture layout comes back, so the full-size
// pictures of <full-detail .glb> are put back before anything is shrunk. If that file came from
// meshy-character-art.mjs, its <name>.shape.json lies beside it, and the rigged mesh is given the
// same shape (the same vertices moved the same way), so body and picture still line up.
// Writes  <id>-site.glb  (every triangle, 2048 px pictures)  and  <id>-game.glb  (about 15,000
// triangles, the most scripts/check-models.mjs likes in a match, and 1024 px pictures).
import sharp from "sharp";
import { readFileSync, statSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune, quantize, reorder, resample, textureCompress, weld, simplify } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { applyShape, frameTo, readShapes } from "./meshy-character-shape.mjs";
import { clipRole } from "../shared/src/model-clips.ts";

const argv = process.argv.slice(2);
// --calm near,far : see calm() below ("--calm 0" leaves the rig as Meshy made it)
const calmAt = argv.indexOf("--calm");
const calmRange = (calmAt < 0 ? "0.22,0.40" : argv.splice(calmAt, 2)[1] ?? "0").split(",").map(Number);
// --robe : for a robe down to the floor (Cleopatra). See robe() and robeCloth() below; --calm is not used then
const robeAt = argv.indexOf("--robe");
if (robeAt >= 0) argv.splice(robeAt, 1);
// --steps k : with --robe, how much of each leg joint's turn the clips keep (1 = all of it, 0 = the legs glide). See shortSteps() below
const stepsAt = argv.indexOf("--steps");
const steps = stepsAt < 0 ? 1 : Number(argv.splice(stepsAt, 2)[1]);
if (!(steps >= 0 && steps <= 1)) throw new Error("--steps must be from 0 to 1");
// --cape : for a cape, a cloak or a long coat. The cloth behind the legs, and the back of the body up to the
//          shoulders, hangs from a joint at shoulder height. It has cleared the boots on every remake it was used on.
// --coat : the same joint at the hip joints, for a skirt that hangs from the waist alone. A weaker fix: a heel kicked
//          up to the seat still reaches the cloth. No character uses it today. See capeCloth() and capeMoves() below
const hangs = ["--cape", "--coat"].filter((flag) => argv.includes(flag));
for (const flag of hangs) argv.splice(argv.indexOf(flag), 1);
if (hangs.length > 1 || (hangs.length && robeAt >= 0)) throw new Error("one of --cape, --coat and --robe, not more");
const hang = hangs[0] === "--cape" ? "shoulders" : hangs[0] === "--coat" ? "hips" : null;
const [animDir, full, outDir, id] = argv;
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
mkdirSync(outDir, { recursive: true });

const state = JSON.parse(readFileSync(join(animDir, "state.json"), "utf8"));
const sets = Object.keys(state.anim); // in the order bought: anim.glb, anim-2.glb, ...
const names = state.names[sets[0]];
const shapeFile = full.replace(/\.glb$/i, "") + ".shape.json";
const shapes = existsSync(shapeFile) ? readShapes(shapeFile) : [];

// Meshy names its spine joints from the top down and the artists' rigs from the hips up. The game
// finds joints by the artists' names (components/astroworld/character-body.tsx), so the remake
// gets those: the same skeleton, spelled the way every other character's is.
const ARTISTS = { Spine02: "Spine", Spine01: "Spine1", Spine: "Spine2", neck: "Neck", head_end: "HeadTop_End" };

/**
 * Joints renamed; the channels that only repeat what the skeleton already says taken out (they are
 * two thirds of Meshy's clips); and every move made to play on the spot, the way
 * scripts/optimize-models.mjs does for the artists' models. The game moves the body: a clip that
 * carries it along (Meshy's Rifle_Jog travels 1.3 m and jumps back) would pull it away from where
 * the server says the player is. The up and down of a step is kept, and so is the fall of a death.
 */
function tidy(doc) {
  const root = doc.getRoot();
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  const hips = [...joints].find((j) => /hips$/i.test(j.getName()));
  let dropped = 0;
  for (const anim of root.listAnimations()) for (const ch of anim.listChannels()) {
    const node = ch.getTargetNode(), path = ch.getTargetPath(), sm = ch.getSampler();
    if (!node || !sm || path === "rotation" || (path === "translation" && node === hips)) continue;
    const rest = path === "scale" ? node.getScale() : node.getTranslation();
    const out = sm.getOutput().getArray(), size = Math.max(1e-3, Math.hypot(...rest));
    let still = true;
    for (let i = 0; i < out.length && still; i++) if (Math.abs(out[i] - rest[i % 3]) > size * 1e-3) still = false;
    if (!still) continue; // a joint that really is moved or stretched by the clip keeps its channel
    ch.dispose(); sm.dispose(); dropped++;
  }
  for (const anim of root.listAnimations()) {
    if (/death/i.test(anim.getName())) continue;
    for (const ch of anim.listChannels()) {
      if (ch.getTargetPath() !== "translation" || ch.getTargetNode() !== hips) continue;
      const out = ch.getSampler().getOutput(), at = out.getArray().slice();
      for (let i = 3; i < at.length; i += 3) {
        at[i] = at[0];
        at[i + 2] = at[2];
      }
      out.setArray(at);
    }
  }
  for (const j of joints) {
    const name = ARTISTS[j.getName()] ?? j.getName();
    if (name !== "headfront") j.setName("mixamorig:" + name);
  }
  return dropped;
}

/**
 * Cloth that hangs far from the legs (the train of a robe, a wide skirt) is hung from the hips.
 * Meshy's rig binds each bit of it to the nearest leg joint, down to the foot and the toes, so a step
 * drags one half of a train forward as a long tongue and an ankle that bends flips the hem up like a
 * tail. Hung from the hips it keeps its shape, sways with them, and pools on the ground in a crouch.
 * Only what is further than `near` metres (on a 1.7 m figure) from the line of every leg joint
 * changes, and fully from `far` on: trousers, boots, holsters and the tails of a coat are nearer and
 * stay as rigged. Returns how many vertices changed.
 */
function calm(doc, near, far, robeJoint = -1, cape = null) {
  if (!(far > near)) return 0;
  const skin = doc.getRoot().listSkins()[0];
  const joints = skin.listJoints(), at = (name) => joints.findIndex((j) => j.getName() === "mixamorig:" + name);
  const LEVELS = ["UpLeg", "Leg", "Foot", "ToeBase"];
  const pairs = LEVELS.map((l) => [at("Left" + l), at("Right" + l)]), hips = at("Hips");
  if (hips < 0 || pairs.some(([l, r]) => l < 0 || r < 0)) return 0;
  const legs = new Set(pairs.flat());
  const where = (i) => joints[i].getWorldTranslation();
  // the line of each leg: hip joint to knee, knee to ankle, ankle to toe
  const lines = [];
  for (const side of [0, 1]) for (let k = 0; k + 1 < pairs.length; k++) lines.push([where(pairs[k][side]), where(pairs[k + 1][side])]);
  const on = [0, 0, 0]; // the point of a line nearest to the last vertex asked about
  const away = (p) => {
    let best = Infinity;
    for (const [a, b] of lines) {
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / Math.max(1e-9, ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2])));
      const d = Math.hypot(ap[0] - t * ab[0], ap[1] - t * ab[1], ap[2] - t * ab[2]);
      if (d < best) { best = d; on[0] = a[0] + t * ab[0]; on[1] = a[1] + t * ab[1]; on[2] = a[2] + t * ab[2]; }
    }
    return best;
  };
  // which way the figure faces: from the ankles to the toes, along the ground
  const toes = [0, 1].map((side) => { const a = where(pairs[2][side]), b = where(pairs[3][side]); return [b[0] - a[0], b[2] - a[2]]; });
  const ahead = [toes[0][0] + toes[1][0], toes[0][1] + toes[1][1]], aheadLength = Math.hypot(...ahead) || 1;
  const to = robeJoint >= 0 ? robeJoint : hips, facing = [ahead[0] / aheadLength, ahead[1] / aheadLength];
  const p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  // for a cape from the shoulders: the trunk's joints, the line of the spine, and the height of the shoulders
  let trunk = null;
  if (cape?.hang === "shoulders") {
    const spine = ["Hips", "Spine", "Spine1", "Spine2", "Neck"].map(at), arms = [at("LeftArm"), at("RightArm")];
    if ([...spine, ...arms].some((n) => n < 0)) throw new Error("--cape: this rig has no spine or arms by the usual names");
    const line = spine.map(where).sort((a, b) => a[1] - b[1]);
    trunk = {
      joints: new Set([...spine, at("LeftShoulder"), at("RightShoulder")]),
      top: (where(arms[0])[1] + where(arms[1])[1]) / 2,
      at: (y) => { // where the spine runs at this height
        let n = 0;
        while (n < line.length - 2 && line[n + 1][1] < y) n++;
        const a = line[n], b = line[n + 1], t = Math.max(0, Math.min(1, (y - a[1]) / Math.max(1e-9, b[1] - a[1])));
        return [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t];
      },
    };
  }
  const parts = [];
  for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const pos = prim.getAttribute("POSITION"), ji = prim.getAttribute("JOINTS_0"), wt = prim.getAttribute("WEIGHTS_0");
    if (!pos || !ji || !wt) continue;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, p); lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
    const k = (hi - lo) / 1.7;
    parts.push({
      prim, pos, ji, wt, k, floor: lo,
      cloth: robeJoint >= 0 ? robeCloth(prim, k, away, on, legs, facing) : null,
      behind: cape ? capeCloth(prim, k, away, on, legs, hips, facing, near, far, trunk) : null,
    });
  }
  if (cape && !capeJoint(doc, cape, parts, { pairs, hips, where, away, facing, near, trunk })) cape = null; // nothing hangs behind these legs
  let changed = 0;
  for (const { pos, ji, wt, k, cloth, behind } of parts) {
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, p); ji.getElement(i, j); wt.getElement(i, w);
      const t = Math.max(0, Math.min(1, (away(p) - near * k) / ((far - near) * k)));
      let c = cape ? behind[i] : 0; // how much of this vertex is cloth hanging behind the legs
      const loose = t * t * (3 - 2 * t); // how far from every leg: this much of it hangs from the hips anyway
      if (c > 0 && c < 1) {
        // right beside a leg it is the cloth's or the leg's, nothing in between: a vertex shared by both is pulled out into a spike
        let held = 0;
        for (let n = 0; n < 4; n++) if (legs.has(j[n])) held += w[n];
        if (held * (1 - loose) >= 0.25) c = c >= 0.5 ? 1 : 0;
      }
      const f = cloth ? cloth[i] : Math.max(loose, c); // a cape never stays with a leg
      const mine = c > 0 ? c * cape.share(p[1]) : 0; // the cape's own joint takes this much of the vertex, from every joint that holds it
      if (f <= 0 && mine <= 0) continue;
      const by = new Map();
      let moved = 0, all = 0;
      for (let n = 0; n < 4; n++) {
        if (!(w[n] > 0)) continue;
        const take = legs.has(j[n]) ? w[n] * f : 0; // this much of a leg joint's hold goes to the hips (or to the robe's own joint)
        by.set(j[n], (by.get(j[n]) ?? 0) + w[n] - take);
        moved += take;
        all += w[n];
      }
      if (moved < 0.005 && mine < 0.005) continue;
      by.set(to, (by.get(to) ?? 0) + moved);
      if (mine > 0) {
        for (const [joint, hold] of by) by.set(joint, hold * (1 - mine));
        by.set(cape.joint, all * mine);
        if (mine >= 0.5) cape.vertices++;
      }
      const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((v, [, x]) => v + x, 0);
      for (let n = 0; n < 4; n++) { j[n] = top[n]?.[0] ?? 0; w[n] = (top[n]?.[1] ?? 0) / sum; }
      ji.setElement(i, j); wt.setElement(i, w);
      changed++;
    }
  }
  if (cape) {
    // forearms and hands as well: a cloak hangs past them
    const limbs = new Set([...legs, ...["LeftForeArm", "RightForeArm", "LeftHand", "RightHand"].map(at).filter((n) => n >= 0)]);
    cape.cut = parts.reduce((sum, part) => sum + capeCut(part.prim, cape.joint, limbs), 0);
  }
  return changed;
}

/**
 * Meshy's mesh is one skin: where a cloak touches a boot or a hand, the two are joined by triangles.
 * Once the cloth turns on a joint of its own, those are pulled out into long spikes from hem to
 * boot. They are taken out, which leaves the cloth free and a small gap where it was joined.
 * Returns how many triangles went.
 */
function capeCut(prim, capeJoint, limbs) {
  const ji = prim.getAttribute("JOINTS_0"), wt = prim.getAttribute("WEIGHTS_0"), indices = prim.getIndices(), index = indices.getArray();
  const count = ji.getCount(), cloth = new Uint8Array(count), limb = new Uint8Array(count), j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  for (let i = 0; i < count; i++) {
    ji.getElement(i, j); wt.getElement(i, w);
    let mine = 0, theirs = 0;
    for (let n = 0; n < 4; n++) { if (j[n] === capeJoint) mine += w[n]; else if (limbs.has(j[n])) theirs += w[n]; }
    cloth[i] = mine >= 0.5 ? 1 : 0;
    limb[i] = theirs >= 0.5 ? 1 : 0;
  }
  const kept = new index.constructor(index.length);
  let n = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    if ((cloth[a] || cloth[b] || cloth[c]) && (limb[a] || limb[b] || limb[c])) continue;
    kept[n++] = a; kept[n++] = b; kept[n++] = c;
  }
  if (n < index.length) indices.setArray(kept.slice(0, n));
  return (index.length - n) / 3;
}

const step = (lo, hi, x) => { const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/**
 * For a robe down to the floor: how much of each vertex is robe (1) and how much is leg (0). A leg is
 * the first surface around its own joints, close to them: what lies behind another surface, seen from
 * the joint, is cloth hanging over the leg, however near. Behind the legs the robe is closed and the
 * legs are not seen, so less counts as leg there than in front, where the boots show through the
 * opening. The answer is then evened out over the surface, so no single triangle is torn between a
 * leg and the robe.
 */
function robeCloth(prim, k, away, on, legs, ahead) {
  const pos = prim.getAttribute("POSITION"), ji = prim.getAttribute("JOINTS_0"), wt = prim.getAttribute("WEIGHTS_0");
  const { at, index, count, bvh } = solid(prim), ray = new THREE.Ray(), p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  const cloth = new Float32Array(count).fill(-1); // -1: no leg joint holds this vertex, nothing to decide
  for (let i = 0; i < count; i++) {
    ji.getElement(i, j); wt.getElement(i, w);
    if (![0, 1, 2, 3].some((n) => w[n] > 0 && legs.has(j[n]))) continue;
    pos.getElement(i, p);
    const d = away(p), dir = [p[0] - on[0], p[1] - on[1], p[2] - on[2]];
    if (d < 1e-5) { cloth[i] = 0; continue; }
    const front = 0.5 + 0.5 * ((dir[0] * ahead[0] + dir[2] * ahead[1]) / d); // 1 straight ahead of the leg, 0 straight behind it
    const reach = step(0.07 + 0.03 * front, 0.10 + 0.04 * front, d / k); // metres from the joint's line, on a 1.7 m figure
    ray.origin.set(on[0], on[1], on[2]);
    ray.direction.set(dir[0] / d, dir[1] / d, dir[2] / d);
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
    const hidden = hit && hit.distance < d - 0.03 * k ? 1 : 0;
    cloth[i] = Math.max(reach, hidden);
  }
  return evenOut(cloth, at, index, k, 0.25, 0.75);
}

/** The triangles of one part of the mesh, ready to be asked what a ray hits first. */
function solid(prim) {
  const pos = prim.getAttribute("POSITION"), count = pos.getCount(), at = new Float32Array(count * 3), p = [0, 0, 0];
  for (let i = 0; i < count; i++) { pos.getElement(i, p); at.set(p, i * 3); }
  const index = Uint32Array.from(prim.getIndices().getArray());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return { at, index, count, bvh: new MeshBVH(geometry) };
}

/**
 * A value for every vertex (-1 where there is nothing to decide), evened out over the surface so no
 * single triangle is torn in two, and then sharpened: 0 up to `from`, 1 from `to` on.
 */
function evenOut(cloth, at, index, k, from, to) {
  const count = cloth.length;
  // vertices at one place count as one, neighbours share an edge
  const place = new Map(), group = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const key = Math.round(at[i * 3] / (1e-4 * k)) + "," + Math.round(at[i * 3 + 1] / (1e-4 * k)) + "," + Math.round(at[i * 3 + 2] / (1e-4 * k));
    if (!place.has(key)) place.set(key, place.size);
    group[i] = place.get(key);
  }
  const size = place.size, next = Array.from({ length: size }, () => new Set());
  for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = group[index[t + e]], b = group[index[t + ((e + 1) % 3)]];
    if (a !== b) { next[a].add(b); next[b].add(a); }
  }
  let value = new Float32Array(size).fill(-1);
  for (let i = 0; i < count; i++) if (cloth[i] >= 0) value[group[i]] = Math.max(value[group[i]], cloth[i]);
  for (let round = 0; round < 10; round++) {
    const after = value.slice();
    for (let g = 0; g < size; g++) {
      if (value[g] < 0) continue;
      let sum = 0, n = 0;
      for (const o of next[g]) if (value[o] >= 0) { sum += value[o]; n++; }
      if (n) after[g] = 0.5 * value[g] + 0.5 * (sum / n);
    }
    value = after;
  }
  for (let i = 0; i < count; i++) cloth[i] = cloth[i] < 0 ? 0 : step(from, to, value[group[i]]);
  return cloth;
}

/**
 * For a cape, a cloak or the skirt of a long coat: how much of each vertex is cloth that hangs
 * behind the legs (1) and how much is not (0). It is cloth if it lies behind the line of a leg and
 * either far from every leg (what calm() hangs from the hips anyway) or behind another surface, seen
 * from the leg: the trouser leg comes first, the cloth after it. And it is the outermost layer, seen
 * from behind: the hem of a tunic under the cape stays with the legs. Both faces of that layer count:
 * Meshy makes some capes a hand thick, and the face toward the legs is as much the cape as the face
 * toward the camera (left with the legs, it hung between the boots as a second cape that never moved).
 * What lies beside the legs or in front of them is not the cape's.
 * A cape from the shoulders (`trunk` given) is also the back of the body from the shoulders down: what
 * the spine and the hips hold, behind the spine, outermost seen from behind. There it mostly lies
 * on the body, with nothing under it to tell it by.
 */
function capeCloth(prim, k, away, on, legs, hips, ahead, near, far, trunk) {
  const pos = prim.getAttribute("POSITION"), ji = prim.getAttribute("JOINTS_0"), wt = prim.getAttribute("WEIGHTS_0"), normals = prim.getAttribute("NORMAL");
  const { at, index, count, bvh } = solid(prim), ray = new THREE.Ray(), p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0], facing = [0, 0, 0];
  const cloth = new Float32Array(count).fill(-1); // -1: neither a leg joint nor the hips (nor the trunk) hold this vertex, nothing to decide
  // Seen from a metre behind: is anything in the way of vertex i, more than the cloth's own folds? One surface in the
  // way of a vertex that faces forward is the other face of the same cloth, and that is not in the way.
  const covered = (i) => {
    ray.origin.set(p[0] - ahead[0] * k, p[1], p[2] - ahead[1] * k);
    ray.direction.set(ahead[0], 0, ahead[1]);
    const first = bvh.raycastFirst(ray, THREE.DoubleSide);
    if (!first || first.distance >= k - 0.05 * k) return false;
    if (!normals) return true;
    normals.getElement(i, facing);
    if (!(facing[0] * ahead[0] + facing[2] * ahead[1] > 0)) return true; // it faces the camera, so what is in the way is another layer
    const crossed = bvh.raycast(ray, THREE.DoubleSide).map((hit) => hit.distance).filter((d) => d < k - 0.005 * k).sort((a, b) => a - b);
    let surfaces = 0, last = -Infinity;
    for (const d of crossed) { if (d - last > 0.001 * k) surfaces++; last = d; } // a ray through an edge hits both its triangles
    return surfaces > 1;
  };
  for (let i = 0; i < count; i++) {
    ji.getElement(i, j); wt.getElement(i, w);
    pos.getElement(i, p);
    if (trunk && p[1] < trunk.top + 0.03 * k) {
      let hold = 0;
      for (let n = 0; n < 4; n++) if (trunk.joints.has(j[n])) hold += w[n];
      if (hold >= 0.5) {
        const [x, z] = trunk.at(p[1]);
        const back = step(0.04 * k, 0.1 * k, -((p[0] - x) * ahead[0] + (p[2] - z) * ahead[1])); // metres behind the spine
        cloth[i] = back > 0 && !covered(i) ? back : 0;
      }
    }
    if (![0, 1, 2, 3].some((n) => w[n] > 0 && (legs.has(j[n]) || j[n] === hips))) continue;
    const d = away(p), dir = [p[0] - on[0], p[1] - on[1], p[2] - on[2]];
    const back = step(0.03 * k, 0.09 * k, -(dir[0] * ahead[0] + dir[2] * ahead[1])); // metres behind the leg's line, on a 1.7 m figure
    if (!(back > 0)) { cloth[i] = Math.max(cloth[i], 0); continue; }
    ray.origin.set(on[0], on[1], on[2]);
    ray.direction.set(dir[0] / d, dir[1] / d, dir[2] / d);
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
    const hidden = hit && hit.distance < d - 0.03 * k ? 1 : 0;
    const is = back * Math.max(hidden, step(near * k, far * k, d));
    cloth[i] = Math.max(cloth[i], is > 0 && !covered(i) ? is : 0);
  }
  return mainPieces(evenOut(cloth, at, index, k, 0.2, 0.8), at, index, k);
}

/**
 * A cape is one big piece. A small patch that passed the same tests somewhere else (a plate of
 * armour over a shin, a pouch behind a thigh) would be torn off its leg and float along with the
 * cloth, so every piece much smaller than the largest is given back: its value becomes 0.
 */
function mainPieces(cloth, at, index, k) {
  const count = cloth.length, place = new Map(), group = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const key = Math.round(at[i * 3] / (1e-4 * k)) + "," + Math.round(at[i * 3 + 1] / (1e-4 * k)) + "," + Math.round(at[i * 3 + 2] / (1e-4 * k));
    if (!place.has(key)) place.set(key, place.size);
    group[i] = place.get(key);
  }
  const some = new Uint8Array(place.size), most = new Uint8Array(place.size); // any cloth at all here; mostly cloth here
  for (let i = 0; i < count; i++) { if (cloth[i] > 0.05) some[group[i]] = 1; if (cloth[i] >= 0.5) most[group[i]] = 1; }
  const piece = Int32Array.from({ length: place.size }, (_, g) => g);
  const of = (g) => { while (piece[g] !== g) g = piece[g] = piece[piece[g]]; return g; };
  for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = group[index[t + e]], b = group[index[t + ((e + 1) % 3)]];
    if (some[a] && some[b]) piece[of(a)] = of(b);
  }
  const size = new Map();
  for (let g = 0; g < place.size; g++) if (most[g]) size.set(of(g), (size.get(of(g)) ?? 0) + 1);
  const least = 0.15 * Math.max(0, ...size.values());
  for (let i = 0; i < count; i++) if (cloth[i] > 0 && !((size.get(of(group[i])) ?? 0) >= least)) cloth[i] = 0;
  return cloth;
}

const CAPE = {
  least: 200, // vertices: fewer than this behind the legs is a pouch or a holster, not a cape
  bin: 0.03, // metres (on a 1.7 m figure): the cloth's line is measured in rings this wide around its joint
  clear: 0.02, // metres the cloth keeps from a leg
  from: 0.15, // metres from the joint: nearer than this nothing is asked of the cloth
  ripple: 6, // degrees: in a move that goes forward the cloth stays this close to its widest turn, so it streams and does not flap
  // fade: metres below the joint over which the cloth comes loose from the body. most: degrees, never thrown back further
  // in a move that goes forward; still: the same for a move that stays in place. stream: degrees it streams back, at least,
  // in a move that goes forward.
  // A skirt hinged at the hips would have to stand out level to clear a heel that kicks up to the seat, and a coat that
  // stands out while its wearer stands still looks wrong: it gets less than it asks for, and a heel may still touch it.
  shoulders: { fade: [0.04, 0.35], most: 50, still: 50, stream: { run: 24, rifleRun: 24, walk: 12, rifleWalk: 12, crouch: 5 } },
  hips: { fade: [0, 0.12], most: 42, still: 15, stream: { run: 28, rifleRun: 28, walk: 15, rifleWalk: 15, crouch: 8 } },
};

/**
 * The cape's own joint, under the hips, at the height the cloth hangs from (the shoulders for a cape,
 * the hip joints for the skirt of a coat) and as far back as it hangs there: turning it throws the
 * cloth back and up, the way a cape streams out behind a runner. Fills in `cape` with what
 * capeMoves() needs: the joint, its place, the line of the cloth as it hangs, and points on the
 * surface of both legs. Returns false when no cloth hangs behind the legs.
 */
function capeJoint(doc, cape, parts, { pairs, hips, where, away, facing, near, trunk }) {
  const skin = doc.getRoot().listSkins()[0], joints = skin.listJoints(), k = parts[0]?.k ?? 1;
  const p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  const hipL = where(pairs[0][0]), hipR = where(pairs[0][1]), mid = [(hipL[0] + hipR[0]) / 2, (hipL[1] + hipR[1]) / 2, (hipL[2] + hipR[2]) / 2];
  const behindOf = (q) => -((q[0] - mid[0]) * facing[0] + (q[2] - mid[2]) * facing[1]);
  const sideOf = (q) => (q[0] - mid[0]) * facing[1] - (q[2] - mid[2]) * facing[0];
  if (joints[pairs[0][0]].getParentNode() !== joints[hips] || joints[pairs[0][1]].getParentNode() !== joints[hips]) throw new Error("--cape: the thighs do not hang from the hips in this rig");
  const set = CAPE[cape.hang];
  let cloth = [];
  for (const { pos, behind } of parts) for (let i = 0; i < pos.getCount(); i++) if (behind[i] >= 0.5) { pos.getElement(i, p); cloth.push(p.slice()); }
  if (cloth.filter((q) => q[1] < mid[1]).length < CAPE.least) return false; // counted below the hips: that is where the legs are
  // the joint: at the height the cloth hangs from, or where it begins if that is lower, and as far back as it hangs there
  const heights = cloth.map((q) => q[1]).sort((a, b) => a - b), top = Math.min(trunk ? trunk.top : mid[1], heights[Math.floor(heights.length * 0.95)]);
  const share = (y) => step(set.fade[0] * k, set.fade[1] * k, top - y); // how much of the cloth at this height turns with the joint
  const near0 = cloth.filter((q) => q[1] <= top && q[1] > top - 0.1 * k).map(behindOf).sort((a, b) => a - b);
  const back = near0.length ? near0[near0.length >> 1] : 0;
  const at = [mid[0] - facing[0] * back, top, mid[2] - facing[1] * back];
  const bind = skin.getInverseBindMatrices(), was = bind.getArray();
  const hipsBack = new THREE.Matrix4().fromArray(was, hips * 16); // from the mesh to the hips' own space
  const mine = new THREE.Vector3(...at).applyMatrix4(hipsBack);
  const node = doc.createNode("mixamorig:Cape").setTranslation(mine.toArray());
  joints[hips].addChild(node);
  skin.addJoint(node);
  const all = new Float32Array(was.length + 16);
  all.set(was);
  all.set(new THREE.Matrix4().makeTranslation(-mine.x, -mine.y, -mine.z).multiply(hipsBack).elements, was.length);
  bind.setArray(all);
  // angles around the joint, seen from the side: 0 straight down, 90 straight back
  const polar = (q) => { const down = at[1] - q[1], out = behindOf(q) - back; return [Math.hypot(down, out), Math.atan2(out, down)]; };
  // points on the legs: what a leg joint holds firmly and what lies close to its line (not cloth), below the seat
  const legAt = new Map(pairs.flatMap(([l, r], level) => [[l, [0, level]], [r, [1, level]]]));
  const points = [];
  let widest = 0;
  for (const { pos, ji, wt, behind } of parts) for (let i = 0; i < pos.getCount(); i++) {
    ji.getElement(i, j); wt.getElement(i, w);
    let best = 0;
    for (let n = 1; n < 4; n++) if (w[n] > w[best]) best = n;
    if (w[best] < 0.6 || !legAt.has(j[best]) || behind[i] > 0.1) continue;
    pos.getElement(i, p);
    if (away(p) > near * k || p[1] > top - 0.15 * k) continue;
    const [side, level] = legAt.get(j[best]);
    points.push({ side, level, here: new THREE.Vector3(...p).applyMatrix4(new THREE.Matrix4().fromArray(was, j[best] * 16)), rest: polar(p) });
    widest = Math.max(widest, Math.abs(sideOf(p)));
  }
  const every = Math.max(1, Math.floor(points.length / 1500));
  const ringOf = (r) => Math.floor(r / (CAPE.bin * k));
  const calves = []; // in each ring around the joint, the back of the legs as they stand
  for (const pt of points) { const n = ringOf(pt.rest[0]); calves[n] = Math.max(calves[n] ?? -Infinity, pt.rest[1]); }
  // the line of the cloth as it hangs: in each ring around the joint, the angle of the cloth nearest to the legs
  const rings = [];
  for (const q of cloth) {
    if (share(q[1]) < 0.9 || Math.abs(sideOf(q)) > widest + 0.08 * k) continue; // only the cloth that turns with the joint, and that the legs can reach
    const [r, a] = polar(q);
    (rings[ringOf(r)] ??= []).push(a);
  }
  // (a scrap of cloth between the legs, or further forward than their backs, is not what a heel kicks through)
  const line = Array.from(rings, (ring, n) => (ring && ring.length >= 3 ? Math.max(calves[n] ?? -Infinity, ring.sort((a, b) => a - b)[Math.floor(ring.length * 0.02)]) : NaN));
  // the axis of the turn, in the joint's own space: across the body, so that the cloth below goes back
  const axis = new THREE.Vector3(facing[1], 0, -facing[0]).transformDirection(hipsBack);
  // The game's crouch sinks the hips 0.4 m on a figure 1.9 m tall (components/astroworld/character-body.tsx), and cloth
  // hung from them would sink through the floor. The joint carries how far it must turn to keep the hem on the ground.
  const floor = Math.min(...parts.map((part) => part.floor)), sink = (0.4 / 1.9) * 1.7 * k;
  const hem = cloth.filter((q) => share(q[1]) >= 0.9).map(polar);
  const lowest = (turn) => hem.reduce((y, [r, a]) => Math.min(y, at[1] - r * Math.cos(a + turn)), Infinity);
  let crouch = 0;
  while (crouch < 60 && lowest((crouch * Math.PI) / 180) - sink < floor) crouch += 2;
  node.setExtras({ cape: { axis: axis.toArray(), crouch: (crouch * Math.PI) / 180 } });
  Object.assign(cape, {
    joint: joints.length, node, at, k, polar, line, share, set, axis, crouch, vertices: 0,
    points: points.filter((_, i) => i % every === 0),
    hipsOut: hipsBack.clone().invert(),
    legs: pairs.map(([l, r]) => [joints[l], joints[r]]), hips: joints[hips],
  });
  // where a leg already touches the cloth as it hangs, it may go on touching it that much
  for (const pt of cape.points) pt.slack = Math.max(0, capeNeed(cape, pt.rest));
  return true;
}

/** How far the cloth must be thrown back (radians) for the point at radius r, angle a, not to come through it. */
function capeNeed(cape, [r, a]) {
  const k = cape.k, n = Math.floor(r / (CAPE.bin * k));
  if (r < CAPE.from * k) return -Infinity; // right at the joint a turn moves the cloth too little to matter
  const hangs = [cape.line[n], cape.line[n - 1], cape.line[n + 1]].find((a) => a === a); // this ring's cloth, or its neighbour's
  if (hangs === undefined) return -Infinity; // the cloth does not reach this far down
  return a + Math.asin(Math.min(1, (CAPE.clear * k) / Math.max(r, 0.05 * k))) - hangs;
}

/**
 * The cape in every clip. A heel that kicks up behind a runner goes through cloth that hangs still,
 * and the player sees that the whole time: the game's camera stands behind them. So at each moment
 * of a clip the joint throws the cloth back as far as the legs of that moment need, and in the moves
 * that go forward at least as far as a cape streams at that pace. Evened out over time, so it swells
 * and sinks with the stride. Not in a death: there the cloth falls with the hips.
 * Returns the widest turn of each clip in degrees.
 */
function capeMoves(doc, cape) {
  const buffer = doc.getRoot().listBuffers()[0], widest = {};
  const quat = (a, i) => new THREE.Quaternion(a[i], a[i + 1], a[i + 2], a[i + 3]);
  const FPS = 30;
  for (const anim of doc.getRoot().listAnimations()) {
    const role = clipRole(anim.getName());
    const tracks = new Map();
    let end = 0;
    for (const ch of anim.listChannels()) {
      const sm = ch.getSampler(), times = sm?.getInput().getArray();
      if (!sm || !times?.length) continue;
      end = Math.max(end, times[times.length - 1]);
      if (ch.getTargetPath() === "rotation") tracks.set(ch.getTargetNode(), sm);
    }
    const turnAt = (node, t) => {
      const sm = tracks.get(node);
      if (!sm) return new THREE.Quaternion(...node.getRotation());
      const times = sm.getInput().getArray(), a = sm.getOutput().getArray(), spline = sm.getInterpolation() === "CUBICSPLINE";
      const key = (i) => quat(a, spline ? i * 12 + 4 : i * 4);
      let hi = 0;
      while (hi < times.length - 1 && times[hi] < t) hi++;
      const lo = Math.max(0, hi - 1);
      if (hi === lo || times[hi] <= times[lo]) return key(hi);
      return key(lo).slerp(key(hi), Math.max(0, Math.min(1, (t - times[lo]) / (times[hi] - times[lo]))));
    };
    const count = Math.max(2, Math.round(end * FPS) + 1), turn = new Float32Array(count);
    const still = role === "death" || role === "deathFront";
    const least = ((cape.set.stream[role] ?? 0) * Math.PI) / 180, most = ((least > 0 ? cape.set.most : cape.set.still) * Math.PI) / 180;
    const one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    if (!still) for (let f = 0; f < count; f++) {
      const t = (end * f) / (count - 1);
      // each leg joint at this moment, as it stands to hips that have not moved
      const now = [[], []];
      for (const side of [0, 1]) {
        let m = cape.hipsOut.clone();
        for (let level = 0; level < cape.legs.length; level++) {
          const node = cape.legs[level][side];
          m = m.clone().multiply(new THREE.Matrix4().compose(v.fromArray(node.getTranslation()).clone(), turnAt(node, t), one.fromArray(node.getScale()).clone()));
          now[side][level] = m;
        }
      }
      let need = least;
      for (const pt of cape.points) {
        const q = v.copy(pt.here).applyMatrix4(now[pt.side][pt.level]);
        need = Math.max(need, capeNeed(cape, cape.polar([q.x, q.y, q.z])) - pt.slack);
      }
      turn[f] = Math.min(most, need);
    }
    // evened out over time: held a moment around each peak, then rounded off. A move that repeats is treated as a ring
    const ring = /idle|walk|run|crouch|rifleBack/i.test(role ?? ""), n = ring ? count - 1 : count;
    const at = (a, i) => a[ring ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))];
    let smooth = Float32Array.from({ length: n }, (_, i) => Math.max(...[-3, -2, -1, 0, 1, 2, 3].map((o) => at(turn, i + o))));
    for (let round = 0; round < 2; round++) smooth = Float32Array.from({ length: n }, (_, i) => (at(smooth, i - 2) + at(smooth, i - 1) + at(smooth, i) + at(smooth, i + 1) + at(smooth, i + 2)) / 5);
    if (least > 0) { // a move that goes forward: the cloth streams, close to its widest turn all the way round
      const floor = Math.max(...smooth) - (CAPE.ripple * Math.PI) / 180;
      smooth = smooth.map((a) => Math.max(a, floor));
    }
    const times = new Float32Array(count), out = new Float32Array(count * 4);
    let peak = 0;
    for (let f = 0; f < count; f++) {
      const angle = at(smooth, f);
      peak = Math.max(peak, angle);
      times[f] = (end * f) / (count - 1);
      out.set([cape.axis.x * Math.sin(angle / 2), cape.axis.y * Math.sin(angle / 2), cape.axis.z * Math.sin(angle / 2), Math.cos(angle / 2)], f * 4);
    }
    const input = doc.createAccessor().setType("SCALAR").setArray(times).setBuffer(buffer);
    const output = doc.createAccessor().setType("VEC4").setArray(out).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation("LINEAR");
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(cape.node).setTargetPath("rotation").setSampler(sampler));
    widest[anim.getName()] = Math.round((peak * 180) / Math.PI);
  }
  return widest;
}

/**
 * A robe down to the floor gets a joint of its own under the hips, and every clip keeps that joint
 * upright: the hips lean and roll in a run or an aiming stance, and cloth hung from them would lift
 * its hem off the ground on one side. It still turns with the body. Past a lean of 35 degrees it
 * starts to follow the hips again, and from 65 it follows them fully, so the robe falls with a body
 * that falls. Returns the new joint's place in the skin.
 */
function robe(doc) {
  const root = doc.getRoot(), skin = root.listSkins()[0], joints = skin.listJoints();
  const hips = joints.find((j) => /hips$/i.test(j.getName()));
  const bind = skin.getInverseBindMatrices(), was = bind.getArray(), at = joints.indexOf(hips);
  const node = doc.createNode("mixamorig:Robe");
  hips.addChild(node);
  skin.addJoint(node);
  const all = new Float32Array(was.length + 16);
  all.set(was);
  all.set(was.subarray(at * 16, at * 16 + 16), was.length);
  bind.setArray(all);
  const q = (a, i = 0) => new THREE.Quaternion(a[i], a[i + 1], a[i + 2], a[i + 3]);
  const above = hips.getParentNode() ? q(hips.getParentNode().getWorldRotation()) : new THREE.Quaternion();
  const rest = above.clone().multiply(q(hips.getRotation())), restBack = rest.clone().invert();
  const buffer = root.listBuffers()[0], still = new THREE.Quaternion();
  for (const anim of root.listAnimations()) {
    const ch = anim.listChannels().find((c) => c.getTargetNode() === hips && c.getTargetPath() === "rotation");
    if (!ch) continue;
    const sm = ch.getSampler(), times = sm.getInput().getArray(), turns = sm.getOutput().getArray();
    const spline = sm.getInterpolation() === "CUBICSPLINE"; // in, value, out for every key
    const out = new Float32Array(times.length * 4);
    let last = null;
    for (let i = 0; i < times.length; i++) {
      const now = above.clone().multiply(q(turns, spline ? i * 12 + 4 : i * 4)); // the hips, as the world sees them
      const moved = now.clone().multiply(restBack); // from the rest to now
      const length = Math.hypot(moved.y, moved.w);
      const turn = length < 1e-6 ? new THREE.Quaternion() : new THREE.Quaternion(0, moved.y / length, 0, moved.w / length); // the part around "up"
      const lean = moved.clone().multiply(turn.clone().invert());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(lean.w))) * 180 / Math.PI;
      const upright = now.clone().invert().multiply(turn).multiply(rest);
      const mine = still.clone().slerp(upright, 1 - step(35, 65, angle));
      if (last && mine.dot(last) < 0) mine.set(-mine.x, -mine.y, -mine.z, -mine.w);
      last = mine;
      out.set([mine.x, mine.y, mine.z, mine.w], i * 4);
    }
    const input = doc.createAccessor().setType("SCALAR").setArray(Float32Array.from(times)).setBuffer(buffer);
    const output = doc.createAccessor().setType("VEC4").setArray(out).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation("LINEAR");
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath("rotation").setSampler(sampler));
  }
  return joints.length;
}

/**
 * Under a robe down to the floor the legs move less: in every clip each joint of a leg (thigh,
 * knee, ankle, toes) turns only `keep` of the way from its rest. A full stride swings the leg out
 * behind the body, through the back of a robe that hangs still, and a wide stance (the idle, the
 * aiming stance) pushes a leg out through its side; the robe hides how far the feet really go.
 * All four joints, or none: bending only the knees less makes it worse (a straighter leg reaches
 * further back), and an ankle left to turn freely lifts the heel through the hem.
 * The thighs also hang from the robe's upright joint, not from the hips: when the hips lean into a
 * run, legs that leaned with them would swing out through the back of a robe that stays upright.
 * Call it after robe(). Returns how many joint tracks were changed.
 */
function shortSteps(doc, keep) {
  const buffer = doc.getRoot().listBuffers()[0];
  const quat = (a, i) => new THREE.Quaternion(a[i], a[i + 1], a[i + 2], a[i + 3]);
  let changed = 0;
  for (const anim of doc.getRoot().listAnimations()) {
    // the robe joint's turn against the hips at any moment of this clip (robe() wrote it, key by key)
    const hung = anim.listChannels().find((c) => c.getTargetNode()?.getName() === "mixamorig:Robe" && c.getTargetPath() === "rotation")?.getSampler();
    const when = hung?.getInput().getArray(), how = hung?.getOutput().getArray();
    const upright = (t) => {
      if (!when) return new THREE.Quaternion();
      let hi = 0;
      while (hi < when.length - 1 && when[hi] < t) hi++;
      const lo = Math.max(0, hi - 1);
      if (hi === lo || when[hi] <= when[lo]) return quat(how, hi * 4);
      return quat(how, lo * 4).slerp(quat(how, hi * 4), Math.max(0, Math.min(1, (t - when[lo]) / (when[hi] - when[lo]))));
    };
    for (const ch of anim.listChannels()) {
      const node = ch.getTargetNode();
      if (ch.getTargetPath() !== "rotation" || !/(Left|Right)((Up)?Leg|Foot|ToeBase)$/.test(node?.getName() ?? "")) continue; // thighs, knees, ankles, toes
      const thigh = /UpLeg$/.test(node.getName());
      const sm = ch.getSampler(), times = sm.getInput().getArray(), turns = Float32Array.from(sm.getOutput().getArray());
      const spline = sm.getInterpolation() === "CUBICSPLINE"; // in, value, out for every key
      const rest = new THREE.Quaternion(...node.getRotation()), q = new THREE.Quaternion();
      for (let i = 0; i < times.length; i++) {
        const at = spline ? i * 12 + 4 : i * 4;
        q.set(turns[at], turns[at + 1], turns[at + 2], turns[at + 3]);
        const sign = q.dot(rest) < 0 ? -1 : 1;
        if (sign < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        const up = thigh ? upright(times[i]) : null;
        const less = rest.clone().slerp(q, keep);
        if (up) less.premultiply(up);
        turns.set([less.x, less.y, less.z, less.w], at);
        if (spline) for (const side of [i * 12, i * 12 + 8]) {
          const slope = quat(turns, side); // not a turn but a rate of change: the same product carries it over
          slope.set(slope.x * keep * sign, slope.y * keep * sign, slope.z * keep * sign, slope.w * keep * sign);
          if (up) slope.premultiply(up);
          turns.set([slope.x, slope.y, slope.z, slope.w], side);
        }
      }
      // an array of its own: the old one may be shared with another clip
      sm.setOutput(doc.createAccessor().setType("VEC4").setArray(turns).setBuffer(buffer));
      changed++;
    }
  }
  return changed;
}

async function load() {
  const doc = await io.read(join(animDir, "anim.glb"));
  const clips = doc.getRoot().listAnimations();
  if (clips.length !== names.length) throw new Error(`${clips.length} clips but ${names.length} names`);
  clips.forEach((c, i) => c.setName(names[i]));
  // The other files hold the same skeleton with other clips: the later sets bought, and the two
  // that come free with a rig. Copy each clip over by joint name.
  const more = sets.slice(1).map((key, i) => [`anim-${i + 2}.glb`, state.names[key]]);
  more.push(["walking.glb", ["Walking"]], ["running.glb", ["Running"]]);
  const byName = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]));
  const buffer = doc.getRoot().listBuffers()[0];
  for (const [file, clipNames] of more) {
    const path = join(animDir, file);
    if (!existsSync(path)) continue;
    const from = (await io.read(path)).getRoot().listAnimations();
    if (from.length < clipNames.length) throw new Error(`${file}: ${from.length} clips but ${clipNames.length} names`);
    for (const [i, name] of clipNames.entries()) {
      const anim = doc.createAnimation(name);
      for (const ch of from[i].listChannels()) {
        const node = byName.get(ch.getTargetNode()?.getName());
        const sm = ch.getSampler();
        if (!node || !sm) continue;
        const input = doc.createAccessor().setType("SCALAR").setArray(sm.getInput().getArray().slice()).setBuffer(buffer);
        const output = doc.createAccessor().setType(sm.getOutput().getType()).setArray(sm.getOutput().getArray().slice()).setBuffer(buffer);
        const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(sm.getInterpolation());
        anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(ch.getTargetPath()).setSampler(sampler));
      }
    }
  }
  // the shape the picture asked for
  if (shapes.length) {
    const world = frameTo(doc, shapes[0].box); // Meshy's rig resized the body: put it back where it was measured
    for (const shape of shapes) applyShape(doc, { ...shape, world });
  }
  tidy(doc);
  const cape = hang ? { hang } : null;
  const calmed = robeAt >= 0 ? calm(doc, 0, 1, robe(doc)) : calm(doc, calmRange[0], calmRange[1] ?? 0, -1, cape);
  if (cape && !said.cape) {
    said.cape = true;
    if (!cape.node) console.log(`${hangs[0]}: no cloth found hanging behind the legs, nothing changed for it`);
    else console.log(`cloth behind the legs hung from a joint of its own at the ${hang}, which streams back clear of the legs: ${cape.vertices} vertices, ${cape.points.length} leg points, ${cape.cut} triangles that tied it to a limb cut, laid back ${cape.crouch} degrees in the game's crouch`);
  }
  if (cape?.node) {
    const widest = capeMoves(doc, cape);
    if (!said.capeMoves) { said.capeMoves = true; console.log("cape thrown back at most (degrees): " + Object.entries(widest).map(([name, a]) => `${name} ${a}`).join(", ")); }
  }
  if (robeAt >= 0 && steps < 1) {
    const tracks = shortSteps(doc, steps);
    if (!said.steps) { said.steps = true; console.log(`shorter steps under the robe: leg joints turn ${Math.round(steps * 100)}% as far in every clip (${tracks} tracks)`); }
  }
  if (calmed && !said.calm) { said.calm = true; console.log(robeAt >= 0 ? `robe hung from a joint of its own that stays upright: ${calmed} vertices` : `cloth far from the legs hung from the hips: ${calmed} vertices`); }
  // the full-size pictures back in
  const hi = (await io.read(full)).getRoot().listMaterials()[0];
  const mat = doc.getRoot().listMaterials()[0];
  const put = (to, from) => to && from && to.setImage(from.getImage()).setMimeType(from.getMimeType());
  put(mat.getBaseColorTexture(), hi.getBaseColorTexture());
  put(mat.getNormalTexture(), hi.getNormalTexture());
  put(mat.getMetallicRoughnessTexture(), hi.getMetallicRoughnessTexture());
  // painted from the art team's picture (meshy-character-art.mjs): the site shows it as painted
  if (hi.getExtras().painted) mat.setExtras({ ...mat.getExtras(), painted: true });
  return doc;
}

const said = {};
const triangles = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
/** The most triangles a shrunk copy may keep (scripts/check-models.mjs warns above 20,000). */
const MOST = 18000;

async function write(doc, file, textureSize, ratio) {
  await doc.transform(dedup(), prune(), weld(), resample());
  if (ratio < 1) {
    // A busy figure (curls, straps, pouches) stops well above the goal at the usual tolerance of 0.2% of
    // its size: it is allowed twice as much, and twice again, until it is light enough for a match.
    const goal = triangles(doc) * ratio;
    for (let error = 0.002; ; error *= 2) {
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, goal / triangles(doc)), error, lockBorder: false }));
      if (triangles(doc) <= MOST || error >= 0.016) break;
    }
  }
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [textureSize, textureSize], quality: 88 }), reorder({ encoder: MeshoptEncoder }), quantize());
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await io.write(file, doc);
  const tris = triangles(doc);
  console.log(`${file}: ${tris} triangles, ${textureSize} px, ${(statSync(file).size / 1e6).toFixed(2)} MB, clips ${doc.getRoot().listAnimations().map((a) => a.getName()).join(", ")}`);
}

if (shapes.length) console.log(`shape from ${shapeFile}: ${shapes.length} rounds`);
await write(await load(), join(outDir, `${id}-site.glb`), 2048, 1);
await write(await load(), join(outDir, `${id}-game.glb`), 1024, 0.15);
