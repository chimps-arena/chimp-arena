// Turns Meshy's rigged remake into web-size files.
//   node scripts/meshy-character-build.mjs <anim dir> <full-detail .glb> <out dir> <id> [--calm near,far | --robe]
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

const argv = process.argv.slice(2);
// --calm near,far : see calm() below ("--calm 0" leaves the rig as Meshy made it)
const calmAt = argv.indexOf("--calm");
const calmRange = (calmAt < 0 ? "0.22,0.40" : argv.splice(calmAt, 2)[1] ?? "0").split(",").map(Number);
// --robe : for a robe down to the floor (Cleopatra). See robe() and robeCloth() below; --calm is not used then
const robeAt = argv.indexOf("--robe");
if (robeAt >= 0) argv.splice(robeAt, 1);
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
function calm(doc, near, far, robeJoint = -1) {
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
  const to = robeJoint >= 0 ? robeJoint : hips;
  let changed = 0;
  for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const pos = prim.getAttribute("POSITION"), ji = prim.getAttribute("JOINTS_0"), wt = prim.getAttribute("WEIGHTS_0");
    if (!pos || !ji || !wt) continue;
    let lo = Infinity, hi = -Infinity;
    const p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, p); lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
    const k = (hi - lo) / 1.7;
    const cloth = robeJoint >= 0 ? robeCloth(prim, k, away, on, legs, [ahead[0] / aheadLength, ahead[1] / aheadLength]) : null;
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, p); ji.getElement(i, j); wt.getElement(i, w);
      const t = Math.max(0, Math.min(1, (away(p) - near * k) / ((far - near) * k))), f = cloth ? cloth[i] : t * t * (3 - 2 * t);
      if (f <= 0) continue;
      const by = new Map();
      let moved = 0;
      for (let n = 0; n < 4; n++) {
        if (!(w[n] > 0)) continue;
        const take = legs.has(j[n]) ? w[n] * f : 0; // this much of a leg joint's hold goes to the hips (or to the robe's own joint)
        by.set(j[n], (by.get(j[n]) ?? 0) + w[n] - take);
        moved += take;
      }
      if (moved < 0.005) continue;
      by.set(to, (by.get(to) ?? 0) + moved);
      const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((v, [, x]) => v + x, 0);
      for (let n = 0; n < 4; n++) { j[n] = top[n]?.[0] ?? 0; w[n] = (top[n]?.[1] ?? 0) / sum; }
      ji.setElement(i, j); wt.setElement(i, w);
      changed++;
    }
  }
  return changed;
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
  const count = pos.getCount(), at = new Float32Array(count * 3), p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  for (let i = 0; i < count; i++) { pos.getElement(i, p); at.set(p, i * 3); }
  const index = Uint32Array.from(prim.getIndices().getArray());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const bvh = new MeshBVH(geometry), ray = new THREE.Ray();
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
  // evened out over the surface: vertices at one place count as one, neighbours share an edge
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
  for (let i = 0; i < count; i++) cloth[i] = cloth[i] < 0 ? 0 : step(0.25, 0.75, value[group[i]]);
  return cloth;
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
  const calmed = robeAt >= 0 ? calm(doc, 0, 1, robe(doc)) : calm(doc, calmRange[0], calmRange[1] ?? 0);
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
