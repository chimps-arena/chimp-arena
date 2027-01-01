// Puts a rigged remake's arms where the reference picture has them, so the picture can be painted on.
//
//   node scripts/meshy-character-pose.mjs <rig.glb> <model.glb> "<reference picture>" <out.glb> [--preview <dir>] [--check]
//     <rig.glb>     Meshy's rigged body (meshy-animate.mjs leaves it in anim/<id>-v2/)
//     <model.glb>   the same body as Meshy first delivered it: its full-size pictures go into <out.glb>
//     --check       only measures and prints: nothing is written
//
// Why: Meshy builds every body with the arms held out (its "A-pose"). Most reference pictures show
// that pose too, but in some the arms hang by the sides (Big Time Danny, Soloman, Astroguard). There
// the picture's sleeve lies over the model's hip, and meshy-character-art.mjs either refuses (the
// outlines overlap under 85%) or paints coat on the arms.
//
// How: the rig's own weights say which vertices follow each upper arm and each forearm. Seen from
// the front, shoulder and elbow are turned until the body's outline covers the picture's figure
// best, and that pose is written as a plain model (no skeleton) with the same texture layout. Paint
// it with meshy-character-art.mjs ... --shape 0, and give the result to meshy-character-build.mjs as
// usual: the build only takes the painted pictures from it, the game's body keeps Meshy's rest pose.
// (--shape 0, because a shape measured on bent arms does not fit the body with its arms held out.)
//
// Free: nothing is sent to Meshy.
import sharp from "sharp";
import * as THREE from "three";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { unrig } from "./transfer-clips.mjs";

const args = process.argv.slice(2);
const flag = (n, f) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : f);
const check = args.includes("--check");
const preview = flag("--preview");
const [rigFile, modelFile, picture, outFile] = args;
if (!rigFile || !modelFile || !picture || (!check && (!outFile || outFile.startsWith("--")))) throw new Error('usage: meshy-character-pose.mjs <rig.glb> <model.glb> "<reference picture>" <out.glb> [--preview <dir>] [--check]');

const N = 512; // the outlines are compared at this size

/* ---------- the picture's figure ---------- */
// The same cut-out as "smooth" in meshy-character-art.mjs (that one runs inside its browser page, so
// it cannot be shared): the backdrop is one smooth surface fitted to the picture's own backdrop
// pixels, and the figure is what the backdrop cannot reach from the picture's frame.
async function figure() {
  const { data: ref } = await sharp(picture).resize(N, N).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const K = 10, T = 34;
  const terms = (x, y) => [1, x, y, x * x, x * y, y * y, x * x * x, x * x * y, x * y * y, y * y * y];
  const solve = (A, rhs) => {
    const n = rhs.length, m = A.map((row, i) => [...row, rhs[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
      [m[c], m[p]] = [m[p], m[c]];
      const d = m[c][c] || 1e-12;
      for (let k = c; k <= n; k++) m[c][k] /= d;
      for (let r = 0; r < n; r++) if (r !== c) { const q = m[r][c]; if (q) for (let k = c; k <= n; k++) m[r][k] -= q * m[c][k]; }
    }
    return m.map((row) => row[n]);
  };
  const flood = (like) => {
    const bg = new Uint8Array(N * N), stack = [];
    for (let x = 0; x < N; x++) stack.push(x, (N - 1) * N + x);
    for (let y = 0; y < N; y++) stack.push(y * N, y * N + N - 1);
    while (stack.length) {
      const p = stack.pop();
      if (bg[p] || !like[p]) continue;
      bg[p] = 1;
      const x = p % N, y = (p - x) / N;
      if (x > 0) stack.push(p - 1);
      if (x < N - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - N);
      if (y < N - 1) stack.push(p + N);
    }
    return bg;
  };
  let bg = new Uint8Array(N * N);
  const F = Math.round(N * 0.03);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (x < F || x >= N - F || y < F || y >= N - F) bg[y * N + x] = 1;
  for (let round = 0; round < 5; round++) {
    const A = Array.from({ length: K }, () => new Float64Array(K)), B = [new Float64Array(K), new Float64Array(K), new Float64Array(K)];
    for (let y = 0; y < N; y += 2) for (let x = 0; x < N; x += 2) {
      if (!bg[y * N + x]) continue;
      const t = terms((x / N) * 2 - 1, (y / N) * 2 - 1), i = (y * N + x) * 3;
      for (let p = 0; p < K; p++) { for (let q = p; q < K; q++) A[p][q] += t[p] * t[q]; for (let c = 0; c < 3; c++) B[c][p] += t[p] * ref[i + c]; }
    }
    for (let p = 0; p < K; p++) for (let q = 0; q < p; q++) A[p][q] = A[q][p];
    const coef = [0, 1, 2].map((c) => solve(A.map((row) => [...row]), [...B[c]]));
    const like = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const t = terms((x / N) * 2 - 1, (y / N) * 2 - 1), i = (y * N + x) * 3, e = [0, 0, 0];
      let d = 0, dot = 0, len = 0;
      for (let c = 0; c < 3; c++) { let v = 0; for (let p = 0; p < K; p++) v += coef[c][p] * t[p]; e[c] = v; d += Math.abs(ref[i + c] - v); dot += ref[i + c] * v; len += v * v; }
      let ok = d < T;
      if (!ok) { // a soft shadow on the floor: the backdrop's own colour, a little darker
        const k = dot / len;
        if (k > 0.62 && k < 1.02) { let r = 0; for (let c = 0; c < 3; c++) r += Math.abs(ref[i + c] - k * e[c]); ok = r < 12; }
      }
      like[y * N + x] = ok ? 1 : 0;
    }
    bg = flood(like);
  }
  // one figure: the largest piece that is not backdrop
  const fig = new Uint8Array(N * N), label = new Int32Array(N * N);
  let best = 0, bestSize = 0, next = 0;
  for (let start = 0; start < N * N; start++) {
    if (bg[start] || label[start]) continue;
    const id = ++next, stack = [start];
    let size = 0;
    while (stack.length) {
      const p = stack.pop();
      if (bg[p] || label[p]) continue;
      label[p] = id; size++;
      const x = p % N, y = (p - x) / N;
      if (x > 0) stack.push(p - 1);
      if (x < N - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - N);
      if (y < N - 1) stack.push(p + N);
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  let x0 = N, x1 = 0, y0 = N, y1 = 0;
  for (let i = 0; i < N * N; i++) if (label[i] === best) { fig[i] = 1; const x = i % N, y = (i - x) / N; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { fig, x0, x1, y0, y1 };
}

/* ---------- the rigged body, standing as it rests ---------- */
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(rigFile);
const skin = doc.getRoot().listSkins()[0];
if (!skin) throw new Error(`${rigFile} has no skeleton: this needs Meshy's rigged body`);
const joints = skin.listJoints();
const jointAt = (name) => {
  const i = joints.findIndex((j) => j.getName() === name);
  if (i < 0) throw new Error(`no joint "${name}" in ${rigFile}`);
  return i;
};
const ibm = skin.getInverseBindMatrices().getArray();
const bone = joints.map((j, i) => new THREE.Matrix4().fromArray(j.getWorldMatrix()).multiply(new THREE.Matrix4().fromArray(ibm, i * 16)).elements);
const SIDES = ["Left", "Right"].map((side) => {
  const arm = jointAt(`${side}Arm`), fore = jointAt(`${side}ForeArm`), hand = jointAt(`${side}Hand`);
  const at = (i) => joints[i].getWorldTranslation();
  return { side, arm, fore, hand, shoulder: at(arm), elbow: at(fore) };
});
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const pos = prim.getAttribute("POSITION"), jn = prim.getAttribute("JOINTS_0"), wt = prim.getAttribute("WEIGHTS_0"), index = prim.getIndices().getArray();
const count = pos.getCount();
const rest = new Float32Array(count * 2); // x, y as the front view sees them (metres)
const wArm = [new Float32Array(count), new Float32Array(count)], wFore = [new Float32Array(count), new Float32Array(count)];
let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
{
  const p = [], j = [], w = [];
  for (let v = 0; v < count; v++) {
    pos.getElement(v, p); jn.getElement(v, j); wt.getElement(v, w);
    const sum = w[0] + w[1] + w[2] + w[3] || 1;
    let x = 0, y = 0;
    for (let k = 0; k < 4; k++) {
      if (!w[k]) continue;
      const m = bone[j[k]], f = w[k] / sum;
      x += f * (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]);
      y += f * (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]);
      SIDES.forEach((s, i) => { if (j[k] === s.arm) wArm[i][v] += f; else if (j[k] === s.fore || j[k] === s.hand) wFore[i][v] += f; });
    }
    rest[v * 2] = x; rest[v * 2 + 1] = y;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
}

/** The body's front view with shoulders turned by a[side] and elbows by e[side] (radians), as x, y pairs. */
const posed = new Float32Array(count * 2);
function pose(a, e) {
  posed.set(rest);
  SIDES.forEach((s, i) => {
    if (!a[i] && !e[i]) return;
    const ca = Math.cos(a[i]), sa = Math.sin(a[i]), ce = Math.cos(e[i]), se = Math.sin(e[i]);
    const [sx, sy] = s.shoulder, [ex, ey] = s.elbow;
    for (let v = 0; v < count; v++) {
      const wa = wArm[i][v], wf = wFore[i][v];
      if (!wa && !wf) continue;
      const x = rest[v * 2], y = rest[v * 2 + 1];
      // upper arm: about the shoulder
      const ax = sx + ca * (x - sx) - sa * (y - sy), ay = sy + sa * (x - sx) + ca * (y - sy);
      // forearm and hand: about the elbow first, then with the upper arm
      const bx = ex + ce * (x - ex) - se * (y - ey), by = ey + se * (x - ex) + ce * (y - ey);
      const fx = sx + ca * (bx - sx) - sa * (by - sy), fy = sy + sa * (bx - sx) + ca * (by - sy);
      posed[v * 2] = x + wa * (ax - x) + wf * (fx - x);
      posed[v * 2 + 1] = y + wa * (ay - y) + wf * (fy - y);
    }
  });
  return posed;
}

/** The outline of `xy` drawn at `s` pixels a metre with the point (0, 0) at (ox, oy): 1 where the body is. */
const shot = new Uint8Array(N * N);
function draw(xy, s, ox, oy) {
  shot.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 2, b = index[t + 1] * 2, c = index[t + 2] * 2;
    const x0 = ox + s * xy[a], y0 = oy - s * xy[a + 1], x1 = ox + s * xy[b], y1 = oy - s * xy[b + 1], x2 = ox + s * xy[c], y2 = oy - s * xy[c + 1];
    const lx = Math.max(0, Math.floor(Math.min(x0, x1, x2))), hx = Math.min(N - 1, Math.ceil(Math.max(x0, x1, x2)));
    const ly = Math.max(0, Math.floor(Math.min(y0, y1, y2))), hy = Math.min(N - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (hx < lx || hy < ly) continue;
    if ((hx - lx) * (hy - ly) <= 2) { // smaller than a pixel: its corners are the outline
      for (const [px, py] of [[x0, y0], [x1, y1], [x2, y2]]) { const X = Math.round(px), Y = Math.round(py); if (X >= 0 && X < N && Y >= 0 && Y < N) shot[Y * N + X] = 1; }
      continue;
    }
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (!area) continue;
    for (let y = ly; y <= hy; y++) for (let x = lx; x <= hx; x++) {
      const w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / area, w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / area;
      if (w0 >= -0.02 && w1 >= -0.02 && w0 + w1 <= 1.02) shot[y * N + x] = 1;
    }
  }
  return shot;
}

const pic = await figure();
function overlap(p) {
  draw(pose([p.aL, p.aR], [p.eL, p.eR]), p.s, p.ox, p.oy);
  let inter = 0, uni = 0;
  for (let i = 0; i < N * N; i++) { inter += shot[i] & pic.fig[i]; uni += shot[i] | pic.fig[i]; }
  return inter / uni;
}
/** Tries each of `keys` a step up and a step down, keeps what covers the picture better, and halves the steps when nothing does. */
function climb(p, keys, steps, least) {
  let best = overlap(p);
  const limit = { aL: 1.05, aR: 1.05, eL: 0.8, eR: 0.8 };
  for (let round = 0; round < 200; round++) {
    let moved = false;
    for (const k of keys) for (const dir of [1, -1]) {
      const q = { ...p, [k]: p[k] + dir * steps[k] };
      if (limit[k] && Math.abs(q[k]) > limit[k]) continue;
      const v = overlap(q);
      if (v > best + 1e-5) { best = v; Object.assign(p, q); moved = true; break; }
    }
    if (!moved) {
      let tiny = true;
      for (const k of keys) { steps[k] *= 0.5; if (steps[k] > least[k]) tiny = false; }
      if (tiny) break;
    }
  }
  return best;
}
const s0 = (pic.y1 - pic.y0) / (maxY - minY);
const p = { s: s0, ox: (pic.x0 + pic.x1) / 2 - (s0 * (minX + maxX)) / 2, oy: pic.y1 + s0 * minY, aL: 0, aR: 0, eL: 0, eR: 0 };
// first where the body stands in the picture, arms as Meshy made them; then the arms with it
const before = climb(p, ["s", "ox", "oy"], { s: s0 * 0.03, ox: 6, oy: 6 }, { s: s0 * 0.0005, ox: 0.05, oy: 0.05 });
const asMade = { ...p };
const all = ["aL", "aR", "eL", "eR", "s", "ox", "oy"];
const after = climb(p, all, { aL: 0.14, aR: 0.14, eL: 0.1, eR: 0.1, s: s0 * 0.02, ox: 4, oy: 4 }, { aL: 0.004, aR: 0.004, eL: 0.004, eR: 0.004, s: s0 * 0.0005, ox: 0.05, oy: 0.05 });
const deg = (r) => ((r * 180) / Math.PI).toFixed(1);
// seen from the front a positive turn is anticlockwise: it lifts the character's left arm and lowers the right one
console.log(`outlines overlap ${(before * 100).toFixed(1)}% as Meshy made the arms, ${(after * 100).toFixed(1)}% with them where the picture has them`);
console.log(`  shoulders turned: left ${deg(p.aL)}, right ${deg(p.aR)} degrees; elbows: left ${deg(p.eL)}, right ${deg(p.eR)}`);

if (preview) {
  mkdirSync(preview, { recursive: true });
  const side = (q) => {
    draw(pose([q.aL, q.aR], [q.eL, q.eR]), q.s, q.ox, q.oy);
    const rgb = Buffer.alloc(N * N * 3);
    for (let i = 0; i < N * N; i++) { const a = pic.fig[i], b = shot[i]; rgb[i * 3] = a && !b ? 235 : a && b ? 215 : 20; rgb[i * 3 + 1] = a && b ? 215 : b ? 150 : 20; rgb[i * 3 + 2] = a && b ? 215 : b ? 245 : 20; }
    return sharp(rgb, { raw: { width: N, height: N, channels: 3 } }).png().toBuffer();
  };
  // white: both; red: only the picture; blue: only the model
  await sharp({ create: { width: 2 * N, height: N, channels: 3, background: "#000" } })
    .composite([{ input: await side(asMade), left: 0, top: 0 }, { input: await side(p), left: N, top: 0 }])
    .jpeg({ quality: 88 })
    .toFile(join(preview, "pose-before-after.jpg"));
}
if (check) process.exit(0);

/* ---------- write that pose as a plain model with the full-size pictures ---------- */
const Z = new THREE.Vector3(0, 0, 1);
const worldTurn = (i) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(new THREE.Matrix4().fromArray(joints[i].getWorldMatrix())));
SIDES.forEach((s, i) => {
  const a = [p.aL, p.aR][i], e = [p.eL, p.eR][i];
  const parent = joints.indexOf(joints[s.arm].getParentNode());
  if (parent < 0) throw new Error(`${s.side}Arm does not hang from a joint`);
  const armW = worldTurn(s.arm), foreW = worldTurn(s.fore), parentW = worldTurn(parent);
  // new turn in the world = the turn about the front axis, then the joint's own; written from its parent
  const arm = parentW.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(Z, a)).multiply(armW);
  const fore = armW.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(Z, e)).multiply(foreW);
  joints[s.arm].setRotation(arm.toArray());
  joints[s.fore].setRotation(fore.toArray());
});
unrig(doc);
const hi = (await io.read(modelFile)).getRoot().listMaterials()[0];
const mat = doc.getRoot().listMaterials()[0];
const put = (to, from) => to && from && to.setImage(from.getImage()).setMimeType(from.getMimeType());
put(mat.getBaseColorTexture(), hi.getBaseColorTexture());
put(mat.getNormalTexture(), hi.getNormalTexture());
put(mat.getMetallicRoughnessTexture(), hi.getMetallicRoughnessTexture());
await doc.transform(prune());
await io.write(outFile, doc);
console.log(`${outFile}: the body with its arms where the picture has them, ${count} vertices, full-size pictures`);
