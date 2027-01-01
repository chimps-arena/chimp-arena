// Makes a Meshy character look like the art team's reference picture it was made from.
//
//   node scripts/meshy-character-art.mjs <in.glb> "<reference picture>" <out.glb> [--preview <dir>]
//        [--shape 2] [--sigma 0.3] [--detail 0.5] [--facing 0.1,0.4] [--through 0.13,0.19] [--sheet 0.025,0.045] [--same 0.9,1.5]
//        [--backdrop auto]
//
// Why: Meshy's texture is "de-lit": even, flat colour with the picture's shading taken out, and
// often lighter than the art. The picture itself has the look the artists chose: deep folds, lit
// armour, the exact olive. Meshy places every strap and glyph close to where the picture has it
// (measured on Deezy Chimp: 95% of the outlines overlap), so the picture can be laid back over the
// model.
//
// How:
//   1. Find the camera the picture was "taken" from: the one whose view of the model best covers
//      the picture's figure (outline overlap, printed as "iou").
//   2. Measure how far each part of the model is from where the picture has it (Deezy: 5 px on
//      average, 11 at most, of the picture's 1024), and move the mesh there: --shape rounds of it,
//      broad moves only, front and back alike (meshy-character-shape.mjs). The moves are saved as
//      <out>.shape.json so the rigged copy of the model can be given the same shape.
//      What is left after that is taken up by bending the picture to the model; without either,
//      every edge shows twice.
//   3. Every texel that camera sees gets the picture's own colour at that spot. The texture's own
//      detail finer than a picture pixel is laid over it, at most --detail stops either way: enough
//      for weave and grain, too little for a glyph or an eye that Meshy drew differently, so there
//      the picture wins. --sigma blurs picture and model (in picture pixels) before they are
//      compared; raise it only if a model cannot be bent to fit and edges show twice.
//   4. Texels just behind what the camera sees (fold bottoms) take the picture too. Surfaces turned
//      edge-on (--facing) and everything the camera cannot see (back, sides, undersides) keep
//      Meshy's texture, with the average change the picture made to texels of the same colour, so
//      the back of a cloak ends up the same olive as its front.
//   5. Thin parts are painted straight through: an arm, a shin, a boot. The far side of such a part
//      is the same thing as its near side, so it takes the picture at the same spot, and the armour
//      lights and trims the artists drew are there from behind too, which is where a player sees
//      their own character from. Five tests, all of which a spot must pass:
//      - thin: --through is how thick (in metres, on a 1.7 m figure) a part may be to count fully,
//        and where it stops counting. A chest or a head is thicker, and its back is not its front.
//      - not a sheet: --sheet is how thin a part may be before it stops counting, and where it
//        counts fully. A hood wall, a robe or an ear is a sheet of a centimetre or two: its near
//        face is its inside, which the artists drew in shadow, and its far face is its outside.
//      - one solid: the camera's ray goes in and out once. A chin in front of a neck, or legs in
//        front of the back of a robe, are several things, and the last is not the first.
//      - the same on both sides: Meshy's own texture has much the same base colour (the middle
//        colour of a patch about 5 cm wide) on the far side as on the near side. A robe with white
//        fur trim in front is purple velvet behind, and a neck has skin in front and hair behind.
//        --same is how many stops apart they may be to count fully, and where it stops counting.
//      - not out of a shadow: where the picture is far darker against Meshy's even colours than it
//        is over the whole figure (the inside of a hood beside the face), that black is a shadow,
//        not the colour of the thing, and it is not laid on the outside. Switched off with --same 0.
//      "--through 0" switches all of this off, "--sheet 0" and "--same 0" only their own test.
//
// What it cannot do: add or take away geometry. Where Meshy closed a hole in the cloak or built a
// fringe the picture does not have, that stays. And the picture's lighting is now painted on: shown
// under strong lights of its own, the model is lit twice.
//
// Free: nothing is sent to Meshy. The texture layout, the triangles and the other maps are
// untouched, and vertices move a centimetre or two at most, so a rig made from <in.glb> fits
// <out.glb> once it has been given the same shape (meshy-character-build.mjs does that).
// Needs Chrome or Edge (the comparison runs on the graphics card in a hidden browser window).
import sharp from "sharp";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, writeFileSync, statSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { tmpdir } from "node:os";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { applyShape, meshWorld, worldBox, writeShapes } from "./meshy-character-shape.mjs";

const args = process.argv.slice(2);
const flag = (n, f) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : f);
const [input, reference, output] = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!input || !reference || !output) throw new Error('usage: meshy-character-art.mjs <in.glb> "<reference picture>" <out.glb> [--preview <dir>] [--sigma 0.3] [--detail 0.5] [--facing 0.1,0.4] [--through 0.13,0.19] [--sheet 0.025,0.045] [--same 0.9,1.5]');
const sigma = Number(flag("--sigma", "0.3"));
// how much of the texture's own fine detail may show over the picture, in stops either way
const detail = Number(flag("--detail", "0.5"));
// A surface turned this far from the camera (0 edge-on, 1 straight at it) starts to take the picture, and this far takes it fully.
// Edge-on surfaces would get one pixel of the picture smeared along them: they keep Meshy's own texture, graded to the picture's colours.
const facing = flag("--facing", "0.1,0.4").split(",").map(Number);
// How many times the mesh itself is moved to where the picture has each body part, before the colours go on. 0 leaves the shape as Meshy made it.
const shapeRounds = Number(flag("--shape", "2"));
// Parts up to the first thickness (metres on a 1.7 m figure) are painted through from the picture; beyond the second, not at all.
const through = flag("--through", "0.13,0.19").split(",").map(Number);
if (through.length < 2 || !(through[1] > through[0])) through.splice(0, 2, 0, 0);
// thinner than this (metres, on a 1.7 m figure) is a sheet of cloth, not a limb: nothing is carried through it
const sheet = flag("--sheet", "0.025,0.045").split(",").map(Number);
through.push(...(sheet.length >= 2 && sheet[1] > sheet[0] ? sheet.slice(0, 2) : [0, 0]));
// how far apart (in stops) the two sides of a thin part may be in Meshy's texture and still count as the same thing
const same = flag("--same", "0.9,1.5").split(",").map(Number);
if (same.length < 2 || !(same[1] > same[0])) same.splice(0, 2, 0, 0);
// how the figure is told from the picture's backdrop: rows | smooth | auto (rows, and smooth if that does not line up). See cutOut in the page.
const backdrop = flag("--backdrop", "auto");
const preview = flag("--preview");
if (preview) mkdirSync(preview, { recursive: true });

const PAGE = /* html */ `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#000}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
const N = 1024;   // the picture
const SS = 2048;  // what the camera draws
const T = 2048;   // the change, per texel (it is smooth: half the texture's size is plenty)
const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(N, N, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });

async function open(url) {
  const scene = new THREE.Scene();
  const root = (await loader.loadAsync(url)).scene; scene.add(root); root.updateMatrixWorld(true);
  const meshes = []; root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; meshes.push(o); } });
  const flat = meshes.map((m) => new THREE.MeshBasicMaterial({ map: m.material.map, side: THREE.DoubleSide }));
  const box = new THREE.Box3().setFromObject(root);
  return { scene, root, meshes, flat, size: box.getSize(new THREE.Vector3()), mid: box.getCenter(new THREE.Vector3()) };
}
let M = await open("/model");
window.use = async (url) => { M = await open(url); return true; };

// the picture, and which of its pixels are the figure (the rest is the studio backdrop)
const img = new Image(); img.src = "/reference"; await img.decode();
const cv = Object.assign(document.createElement("canvas"), { width: N, height: N });
const c2 = cv.getContext("2d", { willReadFrequently: true }); c2.drawImage(img, 0, 0, N, N);
const ref = c2.getImageData(0, 0, N, N).data;
// Two ways to tell the figure from the backdrop (window.cutOut):
//   "rows"    each row's backdrop is the colour at its two ends. Right for an even backdrop.
//   "smooth"  the backdrop is one smooth surface fitted to the picture's own backdrop pixels, and the figure
//             is what the backdrop cannot reach from the picture's frame. For a backdrop that is lighter in
//             the middle than at the edges, and for clothes of nearly the backdrop's colour: there "rows"
//             takes the gap between arm and body for figure, or leaves holes in a white jacket.
const fig = new Uint8Array(N * N);
let fx0 = N, fx1 = 0, fy0 = N, fy1 = 0;
function settle(rough) { // a pixel counts where most of the 5 x 5 around it does
  fig.fill(0);
  for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) { let s = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) s += rough[(y + dy) * N + x + dx]; fig[y * N + x] = s >= 13 ? 1 : 0; }
}
function byRows() {
  const rough = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (const x of [2, 6, 10, 14, N - 15, N - 11, N - 7, N - 3]) { const i = (y * N + x) * 4; r += ref[i]; g += ref[i + 1]; b += ref[i + 2]; n++; }
    r /= n; g /= n; b /= n;
    for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; rough[y * N + x] = Math.abs(ref[i] - r) + Math.abs(ref[i + 1] - g) + Math.abs(ref[i + 2] - b) > 60 ? 1 : 0; }
  }
  settle(rough);
}
function bySurface() {
  const K = 10, T = 34;
  const terms = (x, y) => [1, x, y, x * x, x * y, y * y, x * x * x, x * x * y, x * y * y, y * y * y];
  const solve = (A, rhs) => { // K equations, K unknowns
    const n = rhs.length, m = A.map((row, i) => [...row, rhs[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
      [m[c], m[p]] = [m[p], m[c]];
      const d = m[c][c] || 1e-12;
      for (let k = c; k <= n; k++) m[c][k] /= d;
      for (let r = 0; r < n; r++) if (r !== c) { const q = m[r][c]; if (q) for (let k = c; k <= n; k++) m[r][k] -= q * m[c][k]; }
    }
    return m.map((row) => row[n]);
  };
  // start from the picture's frame, which is backdrop; then fit, see what the backdrop reaches, and fit again
  let bg = new Uint8Array(N * N);
  const F = Math.round(N * 0.03);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (x < F || x >= N - F || y < F || y >= N - F) bg[y * N + x] = 1;
  for (let round = 0; round < 5; round++) {
    const A = Array.from({ length: K }, () => new Float64Array(K)), B = [new Float64Array(K), new Float64Array(K), new Float64Array(K)];
    for (let y = 0; y < N; y += 3) for (let x = 0; x < N; x += 3) {
      if (!bg[y * N + x]) continue;
      const t = terms((x / N) * 2 - 1, (y / N) * 2 - 1), i = (y * N + x) * 4;
      for (let p = 0; p < K; p++) { for (let q = p; q < K; q++) A[p][q] += t[p] * t[q]; for (let c = 0; c < 3; c++) B[c][p] += t[p] * ref[i + c]; }
    }
    for (let p = 0; p < K; p++) for (let q = 0; q < p; q++) A[p][q] = A[q][p];
    const coef = [0, 1, 2].map((c) => solve(A.map((row) => [...row]), [...B[c]]));
    const like = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const t = terms((x / N) * 2 - 1, (y / N) * 2 - 1), i = (y * N + x) * 4, e = [0, 0, 0];
      let d = 0, dot = 0, len = 0;
      for (let c = 0; c < 3; c++) { let v = 0; for (let p = 0; p < K; p++) v += coef[c][p] * t[p]; e[c] = v; d += Math.abs(ref[i + c] - v); dot += ref[i + c] * v; len += v * v; }
      let ok = d < T;
      if (!ok) { // a soft shadow on the floor: the backdrop's own colour, a little darker
        const k = dot / len;
        if (k > 0.62 && k < 1.02) { let r = 0; for (let c = 0; c < 3; c++) r += Math.abs(ref[i + c] - k * e[c]); ok = r < 12; }
      }
      like[y * N + x] = ok ? 1 : 0;
    }
    bg = new Uint8Array(N * N);
    const stack = [];
    for (let x = 0; x < N; x++) stack.push(x, (N - 1) * N + x);
    for (let y = 0; y < N; y++) stack.push(y * N, y * N + N - 1);
    while (stack.length) {
      const p = stack.pop();
      if (bg[p] || !like[p]) continue;
      bg[p] = 1;
      const x = p % N, y = (p - x) / N;
      if (x > 0) stack.push(p - 1); if (x < N - 1) stack.push(p + 1); if (y > 0) stack.push(p - N); if (y < N - 1) stack.push(p + N);
    }
  }
  const rough = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) rough[i] = bg[i] ? 0 : 1;
  settle(rough);
  // one figure: the largest piece. Scraps of floor the surface did not follow are not part of it.
  const label = new Int32Array(N * N); let best = 0, bestSize = 0, next = 0;
  for (let start = 0; start < N * N; start++) {
    if (!fig[start] || label[start]) continue;
    const id = ++next, stack = [start]; let size = 0;
    while (stack.length) {
      const p = stack.pop();
      if (!fig[p] || label[p]) continue;
      label[p] = id; size++;
      const x = p % N, y = (p - x) / N;
      if (x > 0) stack.push(p - 1); if (x < N - 1) stack.push(p + 1); if (y > 0) stack.push(p - N); if (y < N - 1) stack.push(p + N);
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  for (let i = 0; i < N * N; i++) if (label[i] !== best) fig[i] = 0;
}
window.cutOut = (mode) => {
  if (mode === "smooth") bySurface(); else byRows();
  fx0 = N; fx1 = 0; fy0 = N; fy1 = 0;
  let count = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (fig[y * N + x]) { count++; fx0 = Math.min(fx0, x); fx1 = Math.max(fx1, x); fy0 = Math.min(fy0, y); fy1 = Math.max(fy1, y); }
  return count;
};
window.cutOut("rows");

const camera = new THREE.PerspectiveCamera(20, 1, 0.05, 200);
/** p = { d: distance from the figure, h: camera height, s: pixels per unit at the figure, ox, oy: where its middle lands in the picture, yaw } */
function aim(p, m = M) {
  camera.fov = (2 * Math.atan(N / (2 * p.s * p.d)) * 180) / Math.PI;
  camera.near = Math.max(0.05, p.d - 2); camera.far = p.d + 2;
  camera.position.set(m.mid.x, p.h, m.mid.z + p.d);
  camera.rotation.set(0, 0, 0);
  camera.updateProjectionMatrix();
  const e = camera.projectionMatrix.elements; // slide the picture without moving the eye
  e[8] = -((p.ox - N / 2) / (N / 2));
  e[9] = (p.oy - N / 2) / (N / 2);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  m.root.rotation.y = p.yaw ?? 0;
  m.root.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
}
const small = new THREE.WebGLRenderTarget(512, 512);
const sbuf = new Uint8Array(512 * 512 * 4);
function iou(p) {
  aim(p);
  M.meshes.forEach((m) => (m.material = white));
  M.scene.background = new THREE.Color(0);
  renderer.setRenderTarget(small); renderer.render(M.scene, camera); renderer.readRenderTargetPixels(small, 0, 0, 512, 512, sbuf); renderer.setRenderTarget(null);
  let inter = 0, uni = 0;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const a = sbuf[((511 - y) * 512 + x) * 4] > 127 ? 1 : 0, b = fig[y * 2 * N + x * 2]; inter += a & b; uni += a | b; }
  return inter / uni;
}
window.fit = () => {
  const p = { d: 6, h: M.mid.y, s: (fy1 - fy0) / M.size.y, ox: (fx0 + fx1) / 2, oy: (fy0 + fy1) / 2, yaw: 0 };
  let best = iou(p);
  const steps = { d: 2, h: 0.3, s: 20, ox: 12, oy: 12, yaw: 0.06 }, least = { d: 0.02, h: 0.003, s: 0.2, ox: 0.1, oy: 0.1, yaw: 0.001 };
  for (let round = 0; round < 80; round++) {
    let moved = false;
    for (const k of Object.keys(steps)) for (const dir of [1, -1]) {
      const q = { ...p, [k]: p[k] + dir * steps[k] };
      if (q.d < 1.2) continue;
      const v = iou(q);
      if (v > best + 1e-5) { best = v; Object.assign(p, q); moved = true; break; }
    }
    if (!moved) { let tiny = true; for (const k of Object.keys(steps)) { steps[k] *= 0.5; if (steps[k] > least[k]) tiny = false; } if (tiny) break; }
  }
  return { ...p, iou: best };
};

const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
function blur(a, sg, W = N, H = N) {
  const r = Math.ceil(sg * 3), k = new Float32Array(2 * r + 1); let ks = 0;
  for (let i = -r; i <= r; i++) ks += k[i + r] = Math.exp((-i * i) / (2 * sg * sg));
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  const t = new Float32Array(W * H), o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -r; i <= r; i++) { const xx = Math.min(W - 1, Math.max(0, x + i)); s += a[y * W + xx] * k[i + r]; } t[y * W + x] = s; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let i = -r; i <= r; i++) { const yy = Math.min(H - 1, Math.max(0, y + i)); s += t[yy * W + x] * k[i + r]; } o[y * W + x] = s; }
  return o;
}

// A save is sent again if the connection to this script dropped (seen once on a busy PC).
const save = async (name, body) => {
  for (let tries = 1; ; tries++) {
    try { const r = await fetch("/save/" + name, { method: "POST", body }); if (r.ok) return; throw new Error("save " + name + ": " + r.status); }
    catch (e) { if (tries >= 4) throw e; await new Promise((ok) => setTimeout(ok, 400)); }
  }
};
window.bake = async (p, sg, FACING, shapeOnly, THROUGH = [0, 0], SAME = [0, 0]) => {
  aim(p);
  // 1. the model as the picture's camera sees it: texture colours only, plus how far each pixel is
  const camRT = new THREE.WebGLRenderTarget(SS, SS, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(SS, SS, THREE.UnsignedIntType) });
  M.meshes.forEach((m, i) => (m.material = M.flat[i]));
  M.scene.background = null; renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(camRT); renderer.clear(); renderer.render(M.scene, camera);
  const big = new Float32Array(SS * SS * 4); renderer.readRenderTargetPixels(camRT, 0, 0, SS, SS, big);
  const f = SS / N, mr = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)], ma = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) { const i = ((SS - 1 - (y * f + dy)) * SS + x * f + dx) * 4; const al = big[i + 3]; r += big[i] * al; g += big[i + 1] * al; b += big[i + 2] * al; a += al; }
    const j = y * N + x, n = f * f; mr[0][j] = r / n; mr[1][j] = g / n; mr[2][j] = b / n; ma[j] = a / n;
  }
  // 1b. Meshy does not put every strap exactly where the picture has it: it is a few pixels off, and
  //     differently so in different places. Laid over each other as they are, picture and model show
  //     every edge twice. So: find the offset patch by patch (the patch of the picture that matches
  //     the model's best, whatever the lighting: normalised cross-correlation), keep the offsets that
  //     agree with their neighbours, and bend the picture to fit the model. Three rounds, coarse to fine.
  const rl = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)];
  for (let j = 0; j < N * N; j++) for (let ch = 0; ch < 3; ch++) rl[ch][j] = lin(ref[j * 4 + ch] / 255);
  const figf = Float32Array.from(fig);
  const BACKDROP = 0.78; // both get the same flat backdrop, so the outline is matched too and the floor shadow is not
  const lm = new Float32Array(N * N);
  for (let j = 0; j < N * N; j++) lm[j] = ma[j] < 0.5 ? BACKDROP : Math.pow((0.2126 * mr[0][j] + 0.7152 * mr[1][j] + 0.0722 * mr[2][j]) / ma[j], 0.4545);
  const ux = new Float32Array(N * N), uy = new Float32Array(N * N); // model pixel (x, y) shows what the picture has at (x + ux, y + uy)
  const curve = (t) => [(((2 - t) * t - 1) * t) / 2, ((3 * t - 5) * t * t + 2) / 2, (((4 - 3 * t) * t + 1) * t) / 2, ((t - 1) * t * t) / 2];
  function bent() {
    const rw = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)], fw = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const j = y * N + x, sx = Math.max(0, Math.min(N - 1.001, x + ux[j])), sy = Math.max(0, Math.min(N - 1.001, y + uy[j]));
      const x0 = Math.floor(sx), y0 = Math.floor(sy), tx = sx - x0, ty = sy - y0, a = y0 * N + x0;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      // the colours through a curve over 4 x 4 pixels (Catmull-Rom): a straight blend of the nearest four softens the picture
      const kx = curve(tx), ky = curve(ty);
      for (let ch = 0; ch < 3; ch++) {
        const s = rl[ch]; let v = 0;
        for (let m = 0; m < 4; m++) {
          const row = Math.max(0, Math.min(N - 1, y0 - 1 + m)) * N; let r = 0;
          for (let n = 0; n < 4; n++) r += s[row + Math.max(0, Math.min(N - 1, x0 - 1 + n))] * kx[n];
          v += r * ky[m];
        }
        rw[ch][j] = Math.max(0, v);
      }
      fw[j] = figf[a] * w00 + figf[a + 1] * w10 + figf[a + N] * w01 + figf[a + N + 1] * w11;
    }
    return { rw, fw };
  }
  let matched = 0, dropped = 0;
  for (const pass of [{ step: 8, rad: 12, search: 7, smooth: 2 }, { step: 4, rad: 7, search: 3, smooth: 2 }, { step: 4, rad: 5, search: 1, smooth: 1.5 }]) {
    const { rw, fw } = bent();
    const lr = new Float32Array(N * N);
    for (let j = 0; j < N * N; j++) lr[j] = fw[j] < 0.5 ? BACKDROP : Math.pow(0.2126 * rw[0][j] + 0.7152 * rw[1][j] + 0.0722 * rw[2][j], 0.4545);
    const { step, rad, search } = pass, G = Math.floor(N / step), side = 2 * search + 1, n = (2 * rad + 1) * (2 * rad + 1);
    const gx = new Float32Array(G * G), gy = new Float32Array(G * G), gc = new Float32Array(G * G), scores = new Float32Array(side * side);
    for (let gj = 0; gj < G; gj++) for (let gi = 0; gi < G; gi++) {
      const cx = gi * step + (step >> 1), cy = gj * step + (step >> 1), reach = rad + search;
      if (cx - reach < 0 || cy - reach < 0 || cx + reach >= N || cy + reach >= N || ma[cy * N + cx] < 0.5) continue;
      let sm = 0, smm = 0;
      for (let dy = -rad; dy <= rad; dy++) { const row = (cy + dy) * N + cx; for (let dx = -rad; dx <= rad; dx++) { const v = lm[row + dx]; sm += v; smm += v * v; } }
      const vm = smm - (sm * sm) / n;
      if (vm < n * 0.0004) continue; // a flat patch: nothing in it to match
      let best = -2, bx = 0, by = 0;
      for (let sy = -search; sy <= search; sy++) for (let sx = -search; sx <= search; sx++) {
        let sr = 0, srr = 0, smr = 0;
        for (let dy = -rad; dy <= rad; dy++) { const row = (cy + dy) * N + cx, row2 = row + sy * N + sx; for (let dx = -rad; dx <= rad; dx++) { const b = lr[row2 + dx]; sr += b; srr += b * b; smr += lm[row + dx] * b; } }
        const vr = srr - (sr * sr) / n, score = vr < 1e-6 ? -1 : (smr - (sm * sr) / n) / Math.sqrt(vm * vr);
        scores[(sy + search) * side + sx + search] = score;
        if (score > best) { best = score; bx = sx; by = sy; }
      }
      if (best < 0.35) continue;
      let fx = bx, fy = by; // finer than a pixel: the top of a parabola through the best score and its two neighbours
      const at = (sx, sy) => scores[(sy + search) * side + sx + search];
      if (Math.abs(bx) < search) { const l = at(bx - 1, by), r = at(bx + 1, by), den = l - 2 * best + r; if (den < -1e-6) fx += (0.5 * (l - r)) / den; }
      if (Math.abs(by) < search) { const l = at(bx, by - 1), r = at(bx, by + 1), den = l - 2 * best + r; if (den < -1e-6) fy += (0.5 * (l - r)) / den; }
      const k = gj * G + gi;
      gx[k] = fx; gy[k] = fy; gc[k] = (best - 0.35) * (Math.abs(bx) === search || Math.abs(by) === search ? 0.3 : 1); // a best match on the rim of the search is less sure
    }
    const even = () => {
      const cxs = new Float32Array(G * G), cys = new Float32Array(G * G);
      for (let k = 0; k < G * G; k++) { cxs[k] = gx[k] * gc[k]; cys[k] = gy[k] * gc[k]; }
      const bc = blur(gc, pass.smooth, G, G), bx2 = blur(cxs, pass.smooth, G, G), by2 = blur(cys, pass.smooth, G, G);
      for (let k = 0; k < G * G; k++) { const ok = bc[k] > 1e-5; bx2[k] = ok ? bx2[k] / bc[k] : 0; by2[k] = ok ? by2[k] / bc[k] : 0; }
      return [bx2, by2];
    };
    let [ex, ey] = even();
    for (let k = 0; k < G * G; k++) { if (gc[k] <= 0) continue; matched++; if (Math.hypot(gx[k] - ex[k], gy[k] - ey[k]) > 2) { gc[k] = 0; dropped++; } }
    [ex, ey] = even();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = Math.max(0, Math.min(G - 1.001, (x - (step >> 1)) / step)), fy = Math.max(0, Math.min(G - 1.001, (y - (step >> 1)) / step));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, a = y0 * G + x0, j = y * N + x;
      ux[j] += ex[a] * (1 - tx) * (1 - ty) + ex[a + 1] * tx * (1 - ty) + ex[a + G] * (1 - tx) * ty + ex[a + G + 1] * tx * ty;
      uy[j] += ey[a] * (1 - tx) * (1 - ty) + ey[a + 1] * tx * (1 - ty) + ey[a + G] * (1 - tx) * ty + ey[a + G + 1] * tx * ty;
    }
  }
  let off = 0, offMax = 0, offN = 0;
  for (let j = 0; j < N * N; j++) { if (ma[j] < 0.5) continue; const d = Math.hypot(ux[j], uy[j]); off += d; offN++; if (d > offMax) offMax = d; }
  if (shapeOnly) {
    // For the mesh: only the broad part of those offsets (blurred over 5 px), so that body parts move
    // as a whole, on a grid a quarter of the picture's size.
    const wx = new Float32Array(N * N), wy = new Float32Array(N * N);
    for (let j = 0; j < N * N; j++) { wx[j] = ux[j] * ma[j]; wy[j] = uy[j] * ma[j]; }
    const bm = blur(ma, 5), bx = blur(wx, 5), by = blur(wy, 5);
    const G = N / 4, field = new Float32Array(G * G * 2);
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      let sx = 0, sy = 0, sw = 0;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) { const j = (gy * 4 + dy) * N + gx * 4 + dx; sx += bx[j]; sy += by[j]; sw += bm[j]; }
      if (sw > 0.02) { field[(gy * G + gx) * 2] = sx / sw; field[(gy * G + gx) * 2 + 1] = sy / sw; }
    }
    await save("field", field.buffer);
    camRT.dispose();
    const pv = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return { n: N, g: G, clip: Array.from(pv.elements), yaw: p.yaw ?? 0, camZ: camera.position.z, sd: p.s * p.d, bend: off / offN, bendMax: offMax };
  }
  const { rw, fw } = bent();
  // the bent picture, to look at and to measure against
  const cv = document.createElement("canvas"); cv.width = cv.height = N;
  const id = new ImageData(N, N), enc = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  for (let j = 0; j < N * N; j++) { id.data[j * 4] = enc(rw[0][j]); id.data[j * 4 + 1] = enc(rw[1][j]); id.data[j * 4 + 2] = enc(rw[2][j]); id.data[j * 4 + 3] = fw[j] >= 0.5 ? 255 : 0; }
  cv.getContext("2d").putImageData(id, 0, 0);
  const bentPicture = cv.toDataURL("image/png");
  // 2. picture against model, both blurred, only where both have the figure
  const w = new Float32Array(N * N); for (let j = 0; j < N * N; j++) w[j] = fw[j] * ma[j];
  // eps keeps the comparison steady where both are nearly black; any bigger and the picture's deep shadows come out grey
  const bw = blur(w, sg), pic = new Float32Array(N * N * 4), mod = new Float32Array(N * N * 4);
  for (let ch = 0; ch < 3; ch++) {
    const rr = new Float32Array(N * N), mm = new Float32Array(N * N);
    for (let j = 0; j < N * N; j++) { rr[j] = rw[ch][j] * w[j]; mm[j] = mr[ch][j] * fw[j]; }
    const br = blur(rr, sg), bm = blur(mm, sg);
    for (let j = 0; j < N * N; j++) {
      if (bw[j] < 0.05) continue;
      const y = Math.floor(j / N), x = j % N, k = ((N - 1 - y) * N + x) * 4 + ch;
      pic[k] = br[j] / bw[j]; mod[k] = bm[j] / bw[j];
    }
  }
  for (let j = 0; j < N * N; j++) { const y = Math.floor(j / N), x = j % N, t = Math.max(0, Math.min(1, (bw[j] - 0.45) / 0.4)); pic[((N - 1 - y) * N + x) * 4 + 3] = mod[((N - 1 - y) * N + x) * 4 + 3] = t * t * (3 - 2 * t); }
  const asTexture = (a) => {
    const half = new Uint16Array(N * N * 4); for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(a[i]);
    const t = new THREE.DataTexture(half, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  };
  const picTex = asTexture(pic), modTex = asTexture(mod);
  // 2b. the farthest surface along each of the camera's rays: what someone standing behind the figure sees
  const farRT = new THREE.WebGLRenderTarget(SS, SS, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(SS, SS, THREE.UnsignedIntType) });
  const farMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthFunc: THREE.GreaterDepth });
  M.meshes.forEach((m) => (m.material = farMat));
  renderer.state.buffers.depth.setClear(0);
  renderer.setRenderTarget(farRT); renderer.clear(); renderer.render(M.scene, camera);
  renderer.state.buffers.depth.setClear(1);
  // 2c. Two more things a thin part must pass before the picture is carried through it.
  //     One solid only: the camera's ray goes in and out once (an arm, a shin). With more in the way (a
  //     chin in front of a neck, legs in front of the back of a robe) the far surface is another thing.
  const layersRT = new THREE.WebGLRenderTarget(SS, SS, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const countMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "void main(){ gl_FragColor = vec4(1.0 / 255.0, 0.0, 0.0, 1.0); }",
  });
  M.meshes.forEach((m) => (m.material = countMat));
  renderer.setRenderTarget(layersRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(M.scene, camera);
  //     The same on both sides: Meshy's own texture has much the same base colour on the far surface as on
  //     the near one (a sleeve, a boot). Where it has not (white fur trim in front and purple velvet behind,
  //     skin in front and hair behind) the two sides are different things, and the far one keeps Meshy's.
  //     Compared as the middle colour of a patch about 5 cm wide, so that a light strip, a trim or a buckle
  //     on the near side is not taken for a difference and still goes through.
  const Q = N / 4, cell = SS / Q, same = new Uint8Array(Q * Q * 4);
  if (SAME[1] > 0) {
    const farColRT = new THREE.WebGLRenderTarget(SS, SS, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(SS, SS, THREE.UnsignedIntType) });
    const farFlat = M.flat.map((m) => { const c = m.clone(); c.depthFunc = THREE.GreaterDepth; return c; });
    M.meshes.forEach((m, i) => (m.material = farFlat[i]));
    renderer.state.buffers.depth.setClear(0);
    renderer.setRenderTarget(farColRT); renderer.clear(); renderer.render(M.scene, camera);
    renderer.state.buffers.depth.setClear(1);
    const bigFar = new Float32Array(SS * SS * 4); renderer.readRenderTargetPixels(farColRT, 0, 0, SS, SS, bigFar);
    farColRT.dispose(); farFlat.forEach((m) => m.dispose());
    // both pictures in cells of 4 picture pixels (rows from the bottom up, as the camera's picture is read)
    const coarse = (src) => {
      const c = new Float32Array(Q * Q * 4);
      for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let dy = 0; dy < cell; dy++) for (let dx = 0; dx < cell; dx++) { const i = ((y * cell + dy) * SS + x * cell + dx) * 4, al = src[i + 3]; r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al; }
        const j = (y * Q + x) * 4, n = cell * cell;
        if (a > 0) { c[j] = r / a; c[j + 1] = g / a; c[j + 2] = b / a; }
        c[j + 3] = a / n;
      }
      return c;
    };
    const nearC = coarse(big), farC = coarse(bigFar), R = 3, pool = new Float32Array((2 * R + 1) * (2 * R + 1));
    const middle = (c, x, y, ch) => {
      let n = 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= Q || yy >= Q) continue;
        const j = (yy * Q + xx) * 4; if (c[j + 3] >= 0.5) pool[n++] = c[j + ch];
      }
      if (n < 5) return -1;
      const part = pool.subarray(0, n); part.sort();
      return part[n >> 1];
    };
    // the picture in the same cells (its rows run from the top down)
    const picC = new Float32Array(Q * Q * 4), per = N / Q;
    for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < per; dy++) for (let dx = 0; dx < per; dx++) { const j = ((Q - 1 - y) * per + dy) * N + x * per + dx, al = fw[j]; r += rw[0][j] * al; g += rw[1][j] * al; b += rw[2][j] * al; a += al; }
      const k = (y * Q + x) * 4;
      if (a > 0) { picC[k] = r / a; picC[k + 1] = g / a; picC[k + 2] = b / a; }
      picC[k + 3] = a / (per * per);
    }
    // Not out of a shadow either. The near surface may be the inside of a hollow that the artists drew
    // black (the hood beside the face), and that black is not the colour of anything: it must not be laid
    // on the outside. "In shadow" is the picture being far darker against Meshy's even colours than it is
    // over the figure as a whole. shade[] is that, in stops, per cell.
    const pass = new Float32Array(Q * Q), shade = new Float32Array(Q * Q).fill(NaN), usual = [];
    for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) {
      let worst = 0, lp = 0, ln = 0;
      for (let ch = 0; ch < 3 && worst < 99; ch++) {
        const a = middle(nearC, x, y, ch), b = middle(farC, x, y, ch), c = middle(picC, x, y, ch);
        worst = a < 0 || b < 0 || c < 0 ? 99 : Math.max(worst, Math.abs(Math.log2((a + 0.02) / (b + 0.02))));
        ln += a; lp += c;
      }
      const t = Math.max(0, Math.min(1, (worst - SAME[0]) / (SAME[1] - SAME[0])));
      pass[y * Q + x] = 1 - t * t * (3 - 2 * t);
      if (worst < 99) { shade[y * Q + x] = Math.log2((lp / 3 + 0.01) / (ln / 3 + 0.01)); if (nearC[(y * Q + x) * 4 + 3] >= 0.5) usual.push(shade[y * Q + x]); }
    }
    usual.sort((a, b) => a - b);
    const mid = usual.length ? usual[usual.length >> 1] : 0;
    for (let j = 0; j < Q * Q; j++) {
      if (!(pass[j] > 0)) continue;
      const t = Math.max(0, Math.min(1, (shade[j] - (mid - 1.6)) / 0.7)); // from 1.6 stops darker than usual (nothing) to 0.9 (all)
      pass[j] *= t * t * (3 - 2 * t);
    }
    // nothing goes through right beside a place that differs, and the rest fades in
    const least = new Float32Array(Q * Q);
    for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) {
      let v = 1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = Math.max(0, Math.min(Q - 1, x + dx)), yy = Math.max(0, Math.min(Q - 1, y + dy)); v = Math.min(v, pass[yy * Q + xx]); }
      least[y * Q + x] = v;
    }
    for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) {
      let v = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = Math.max(0, Math.min(Q - 1, x + dx)), yy = Math.max(0, Math.min(Q - 1, y + dy)); v += least[yy * Q + xx]; }
      same[(y * Q + x) * 4] = Math.round(255 * v / 9);
    }
  } else for (let j = 0; j < Q * Q; j++) same[j * 4] = 255;
  const sameTex = new THREE.DataTexture(same, Q, Q, THREE.RGBAFormat);
  sameTex.minFilter = sameTex.magFilter = THREE.LinearFilter; sameTex.needsUpdate = true;
  // 3. per texel: can the camera see it, and if so what do the picture and the model show at that spot
  const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  // how much the depth picture changes per metre at the figure (a character stands about 1.7 m)
  const perMetre = (M.size.y / 1.7) * (camera.far * camera.near) / (p.d * p.d * (camera.far - camera.near));
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { refVP: { value: vp }, refPos: { value: camera.position.clone() }, tDepth: { value: camRT.depthTexture }, tGain: { value: picTex }, fLo: { value: FACING[0] }, fHi: { value: FACING[1] }, dLo: { value: 0.012 * perMetre }, dHi: { value: 0.05 * perMetre }, tFar: { value: farRT.depthTexture }, tLayers: { value: layersRT.texture }, tSame: { value: sameTex }, tLo: { value: THROUGH[0] * perMetre }, tHi: { value: Math.max(THROUGH[1], 1e-6) * perMetre }, sLo: { value: (THROUGH[2] ?? 0) * perMetre }, sHi: { value: Math.max(THROUGH[3] ?? 0, 1e-6) * perMetre }, uBack: { value: 0 } },
    vertexShader: "varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }",
    fragmentShader: "uniform mat4 refVP; uniform vec3 refPos; uniform sampler2D tDepth; uniform sampler2D tFar; uniform sampler2D tLayers; uniform sampler2D tSame; uniform sampler2D tGain; uniform float dLo; uniform float dHi; uniform float fLo; uniform float fHi; uniform float tLo; uniform float tHi; uniform float sLo; uniform float sHi; uniform float uBack; varying vec3 vW; varying vec3 vN;" +
      "void main(){ vec4 c = refVP * vec4(vW, 1.0); vec3 n = c.xyz / c.w; vec2 s = n.xy * 0.5 + 0.5; float d = n.z * 0.5 + 0.5;" +
      " float facing = dot(normalize(vN), normalize(refPos - vW));" +
      // A texel just behind what the camera sees (the bottom of a fold, the gap under a strap) takes the
      // picture's change at that spot too: that is where the artists put their deepest shadows.
      // Further back than dHi it is another part of the body, and the picture says nothing about it.
      " float near = texture2D(tDepth, s).x; float far = texture2D(tFar, s).x;" +
      " float vis = 1.0 - smoothstep(dLo, dHi, d - near);" +
      // Seen from behind instead: the texel is on the farthest surface of that ray, turned away from the
      // camera, and the part it belongs to is thin there (near and far surface close together), is the
      // only thing on that ray (in once, out once) and looks the same on both sides in Meshy's texture.
      // Not a sheet of cloth either (a hood wall, a robe, an ear): its near face is its inside, drawn in
      // shadow, and its far face is its outside.
      " float thin = smoothstep(sLo, sHi, far - near) * (1.0 - smoothstep(tLo, tHi, far - near)) * (1.0 - smoothstep(2.5, 3.5, texture2D(tLayers, s).r * 255.0)) * texture2D(tSame, s).r;" +
      " float visB = (1.0 - smoothstep(dLo, dHi, far - d)) * thin;" +
      " if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) { vis = 0.0; visB = 0.0; }" +
      // Only well inside the picture's figure: at its very outline a pixel is part backdrop, and on the tip
      // of a torn hem that showed as a pale speck.
      " vec4 g = texture2D(tGain, s);" +
      " float e = 2.0 / 1024.0; float inside = min(min(texture2D(tGain, s + vec2(e, 0.0)).a, texture2D(tGain, s - vec2(e, 0.0)).a), min(texture2D(tGain, s + vec2(0.0, e)).a, texture2D(tGain, s - vec2(0.0, e)).a));" +
      " inside = min(g.a, inside) * smoothstep(0.6, 1.0, inside);" +
      " float w = vis * smoothstep(fLo, fHi, facing) * inside;" +
      " float wb = visB * smoothstep(fLo, fHi, -facing) * inside;" +
      " gl_FragColor = vec4(g.rgb, uBack > 0.5 ? wb : 0.01 + 0.99 * w); }",
  });
  const uvRT = new THREE.WebGLRenderTarget(T, T, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  M.meshes.forEach((m) => (m.material = mat));
  const out = new Float32Array(T * T * 4);
  let seen = 0, covered = 0;
  for (const [name, tex] of [["pic", picTex], ["model", modTex]]) {
    mat.uniforms.tGain.value = tex;
    mat.uniforms.uBack.value = name === "model" ? 1 : 0; // the second pass carries the seen-from-behind weight in its fourth number
    renderer.setRenderTarget(uvRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(M.scene, camera);
    renderer.readRenderTargetPixels(uvRT, 0, 0, T, T, out);
    if (name === "pic") for (let i = 3; i < out.length; i += 4) { if (out[i] > 0.005) covered++; if (out[i] > 0.5) seen++; }
    await save(name, out.buffer);
  }
  // 4. For what the camera cannot see: how open each texel is (1 nothing in the way, 0 buried in a
  //    fold), found by lighting the model from 128 sides and counting the light that arrives, and
  //    how far it faces up. Outside, the front teaches what the picture does with those two.
  const A = 1024, K = 128, R = (M.size.length() / 2) * 1.05;
  const depthRT = new THREE.WebGLRenderTarget(A, A, { depthTexture: new THREE.DepthTexture(A, A, THREE.UnsignedIntType) });
  const openRT = new THREE.WebGLRenderTarget(A, A, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const ortho = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, 2 * R + 0.02);
  const depthMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  const uvVertex = "varying vec3 vW; varying vec3 vN; varying vec2 vUv; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }";
  const openMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { lightVP: { value: new THREE.Matrix4() }, lightDir: { value: new THREE.Vector3() }, tDepth: { value: depthRT.depthTexture }, bias: { value: 0.004 / (2 * R) }, push: { value: 0.006 * (M.size.y / 1.7) } },
    vertexShader: uvVertex,
    fragmentShader: "uniform mat4 lightVP; uniform vec3 lightDir; uniform sampler2D tDepth; uniform float bias; uniform float push; varying vec3 vW; varying vec3 vN;" +
      "void main(){ vec3 n = normalize(vN); float c = dot(n, lightDir); if (c <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }" +
      " vec4 q = lightVP * vec4(vW + n * push, 1.0); vec3 s = q.xyz / q.w * 0.5 + 0.5;" +
      " float vis = s.z - bias <= texture2D(tDepth, s.xy).x ? 1.0 : 0.0; gl_FragColor = vec4(vis * c, c, 0.0, 1.0); }",
  });
  const sumV = new Float32Array(A * A), sumC = new Float32Array(A * A), cover = new Uint8Array(A * A), px = new Uint8Array(A * A * 4);
  const centre = new THREE.Box3().setFromObject(M.root).getCenter(new THREE.Vector3()), dir = new THREE.Vector3();
  for (let k = 0; k < K; k++) {
    const y = 1 - (2 * (k + 0.5)) / K, r = Math.sqrt(1 - y * y), phi = k * 2.399963229728653; // evenly over the sphere
    dir.set(Math.cos(phi) * r, y, Math.sin(phi) * r);
    ortho.position.copy(centre).addScaledVector(dir, R + 0.01);
    ortho.up.set(0, Math.abs(y) > 0.99 ? 0 : 1, Math.abs(y) > 0.99 ? 1 : 0);
    ortho.lookAt(centre); ortho.updateMatrixWorld(true);
    M.meshes.forEach((m) => (m.material = depthMat));
    renderer.setRenderTarget(depthRT); renderer.clear(); renderer.render(M.scene, ortho);
    openMat.uniforms.lightVP.value.multiplyMatrices(ortho.projectionMatrix, ortho.matrixWorldInverse);
    openMat.uniforms.lightDir.value.copy(dir);
    M.meshes.forEach((m) => (m.material = openMat));
    renderer.setRenderTarget(openRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(M.scene, ortho);
    renderer.readRenderTargetPixels(openRT, 0, 0, A, A, px);
    for (let i = 0; i < A * A; i++) if (px[i * 4 + 3]) { cover[i] = 1; sumV[i] += px[i * 4]; sumC[i] += px[i * 4 + 1]; }
  }
  let open = new Float32Array(A * A), has = cover;
  for (let i = 0; i < A * A; i++) open[i] = cover[i] && sumC[i] > 0 ? sumV[i] / sumC[i] : 1;
  for (let pass = 0; pass < 8; pass++) { // into the gaps between the texture's islands, so that blending at their edges finds a value
    const next = has.slice(), o2 = open.slice();
    for (let y = 1; y < A - 1; y++) for (let x = 1; x < A - 1; x++) {
      const i = y * A + x; if (has[i]) continue;
      let n = 0, v = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * A + dx; if (has[j]) { n++; v += open[j]; } }
      if (n) { o2[i] = v / n; next[i] = 1; }
    }
    has = next; open = o2;
  }
  const openHalf = new Uint16Array(A * A * 4); for (let i = 0; i < A * A; i++) openHalf[i * 4] = THREE.DataUtils.toHalfFloat(open[i]);
  const openTex = new THREE.DataTexture(openHalf, A, A, THREE.RGBAFormat, THREE.HalfFloatType);
  openTex.minFilter = openTex.magFilter = THREE.LinearFilter; openTex.needsUpdate = true;
  const shadeMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { tOpen: { value: openTex } }, vertexShader: uvVertex,
    fragmentShader: "uniform sampler2D tOpen; varying vec3 vN; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tOpen, vUv).r, normalize(vN).y * 0.5 + 0.5, 0.0, 1.0); }",
  });
  M.meshes.forEach((m) => (m.material = shadeMat));
  renderer.setRenderTarget(uvRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(M.scene, camera);
  renderer.readRenderTargetPixels(uvRT, 0, 0, T, T, out);
  await save("shade", out.buffer);
  renderer.setRenderTarget(null);
  farRT.dispose(); layersRT.dispose(); sameTex.dispose();
  return { T, covered: covered / (T * T), seen: seen / covered, bend: off / offN, bendMax: offMax, matched, dropped, bentPicture };
};

/** A model drawn from the picture's camera with texture colours only, as a PNG three times the picture's size (made smaller again outside: that is as sharp as a screen shows it). */
window.unlit = async (p, url) => {
  const m = url === "/model" ? M : await open(url);
  aim(p, m);
  m.meshes.forEach((x, i) => (x.material = m.flat[i]));
  m.flat.forEach((f) => { if (f.map) { f.map.anisotropy = 16; f.map.needsUpdate = true; } });
  m.scene.background = null; renderer.setClearColor(0x000000, 0);
  renderer.setSize(N * 3, N * 3, false);
  renderer.setRenderTarget(null); renderer.clear(); renderer.render(m.scene, camera);
  const url2 = renderer.domElement.toDataURL("image/png");
  renderer.setSize(N, N, false);
  return url2;
};
window.ready = true;
</script>`;

/* ---------- a local server (page, three.js, the model, the picture) and a hidden browser ---------- */
const three = resolve("node_modules/three");
const shapedFile = join(tmpdir(), `meshy-art-shaped-${process.pid}.glb`);
const saved = {};
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (req.method === "POST" && path.startsWith("/save/")) {
    const parts = [];
    req.on("data", (c) => parts.push(c));
    req.on("end", () => ((saved[path.slice(6)] = Buffer.concat(parts)), res.writeHead(200).end("ok")));
    return;
  }
  try {
    let body, type = "application/octet-stream";
    if (path === "/") [body, type] = [PAGE, "text/html"];
    else if (path === "/model") body = await readFile(input);
    else if (path === "/out") body = await readFile(output);
    else if (path === "/shaped") body = await readFile(shapedFile);
    else if (path === "/reference") [body, type] = [await readFile(reference), "image/png"];
    else if (path.startsWith("/three/")) {
      const file = join(three, normalize(path.slice(7)));
      if (!file.startsWith(three)) throw 0;
      body = await readFile(file);
      type = { ".js": "text/javascript", ".wasm": "application/wasm" }[extname(file)] ?? type;
    } else throw 0;
    res.writeHead(200, { "content-type": type }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
server.keepAliveTimeout = 0; // the page's saves come minutes apart: never close its idle connection under it
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const CHROME = process.env.CHROME_PATH ?? ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
if (!CHROME) throw new Error("No Chrome or Edge found - set CHROME_PATH");
const PORT = 9300 + Math.floor(Math.random() * 500);
const AWAKE = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion"];
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), `character-art-${PORT}`)}`, "--window-size=1100,1100", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--no-first-run", ...AWAKE, "about:blank"], { stdio: "ignore" });
process.on("exit", () => chrome.kill());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 60 && !target; i++) {
  await sleep(200);
  try {
    target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === "page");
  } catch {
    /* not up yet */
  }
}
if (!target) throw new Error("The browser didn't start");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
const send = (method, params = {}) => new Promise((done) => { const n = ++seq; waiting.set(n, done); ws.send(JSON.stringify({ id: n, method, params })); });
const run = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
};
await send("Page.enable");
await send("Page.navigate", { url: ORIGIN });
for (let i = 0; i < 480 && !(await run("window.ready === true").catch(() => false)); i++) await sleep(250);

if (backdrop === "smooth") await run('window.cutOut("smooth")');
let fit = await run("window.fit()");
console.log(`camera found: outlines overlap ${(fit.iou * 100).toFixed(1)}% (iou)${backdrop === "smooth" ? ", figure cut out against a smooth backdrop" : ""}`);
if (fit.iou < 0.93 && backdrop === "auto") {
  // the cut-out may be what is wrong, not the model: try the other way of telling figure from backdrop
  // (below 93% there is something to gain: a cut-out that takes backdrop for figure paints grey on the edges)
  await run('window.cutOut("smooth")');
  const again = await run("window.fit()");
  console.log(`  figure cut out against a smooth backdrop instead: outlines overlap ${(again.iou * 100).toFixed(1)}%`);
  if (again.iou > fit.iou) fit = again;
  else await run('window.cutOut("rows")');
}
if (fit.iou < 0.85) throw new Error("the model does not line up with the picture (under 85%): wrong picture for this model?");

/* ---------- the shape: move the mesh to where the picture has each body part ---------- */
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const shapes = [];
const world0 = meshWorld(doc), box0 = worldBox(doc, world0); // where the model stands before any of it moves
for (let round = 0; round < shapeRounds; round++) {
  const sh = await run(`window.bake(${JSON.stringify(fit)}, ${sigma}, ${JSON.stringify(facing)}, true)`);
  if (!saved.field) throw new Error("the browser sent no shape back");
  const shape = { ...sh, world: world0, box: box0, field: new Float32Array(saved.field.buffer.slice(saved.field.byteOffset, saved.field.byteOffset + sh.g * sh.g * 8)) };
  const moved = applyShape(doc, shape);
  shapes.push(shape);
  await io.write(shapedFile, doc);
  await run(`window.use("/shaped?${round}")`);
  fit = await run("window.fit()");
  console.log(`shape, round ${round + 1}: the model was ${sh.bend.toFixed(2)} px off the picture on average (${sh.bendMax.toFixed(1)} at most); its vertices moved ${(moved.mean * 1000).toFixed(1)} mm on average, ${(moved.max * 1000).toFixed(1)} at most; outlines now overlap ${(fit.iou * 100).toFixed(1)}%`);
}
if (shapes.length) writeShapes(output.replace(/\.glb$/i, "") + ".shape.json", shapes);
rmSync(shapedFile, { force: true });

// "before": the model in its new shape, still in Meshy's colours
const before = preview ? await run(`window.unlit(${JSON.stringify(fit)}, "/model")`) : null;
const info = await run(`window.bake(${JSON.stringify(fit)}, ${sigma}, ${JSON.stringify(facing)}, false, ${JSON.stringify(through)}, ${JSON.stringify(same)})`);
console.log(`picture bent to fit the model: ${info.bend.toFixed(2)} px on average, ${info.bendMax.toFixed(1)} px at most (${info.matched} patches matched, ${info.dropped} dropped as out of step with their neighbours)`);
console.log(`texture covered by the model: ${(info.covered * 100).toFixed(0)}%; of that, seen front-on by the picture's camera: ${(info.seen * 100).toFixed(0)}%`);
if (!saved.pic || !saved.model || !saved.shade) throw new Error("the browser sent nothing back");

/* ---------- apply it to the colour texture ---------- */
const T = info.T;
// per texel of a T x T map: what the picture shows there (gp) and what the model shows there (gm),
// both in linear light and blurred by --sigma; the fourth number of gp is how well the camera sees the texel,
// the fourth number of gm how well someone behind the figure sees it on a thin part (--through)
const gp = new Float32Array(saved.pic.buffer, saved.pic.byteOffset, T * T * 4);
const gm = new Float32Array(saved.model.buffer, saved.model.byteOffset, T * T * 4);
// and for the shading of what the camera cannot see: how open the texel is (0 buried .. 1 open), how far it faces up (0 down .. 1 up)
const gs = new Float32Array(saved.shade.buffer, saved.shade.byteOffset, T * T * 4);
// Spread both a few texels past each island's edge: the renderer blends those in.
{
  let has = new Uint8Array(T * T);
  for (let i = 0; i < T * T; i++) has[i] = gp[i * 4 + 3] > 0.005 ? 1 : 0;
  const sum = new Float32Array(10);
  for (let pass = 0; pass < 6; pass++) {
    const next = has.slice();
    for (let y = 1; y < T - 1; y++) for (let x = 1; x < T - 1; x++) {
      const i = y * T + x;
      if (has[i]) continue;
      let n = 0; sum.fill(0);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (i + dy * T + dx) * 4; if (!has[j >> 2]) continue;
        n++; sum[0] += gp[j]; sum[1] += gp[j + 1]; sum[2] += gp[j + 2]; sum[3] += gp[j + 3]; sum[4] += gm[j]; sum[5] += gm[j + 1]; sum[6] += gm[j + 2]; sum[7] += gs[j]; sum[8] += gs[j + 1]; sum[9] += gm[j + 3];
      }
      if (!n) continue;
      for (let k = 0; k < 4; k++) gp[i * 4 + k] = sum[k] / n;
      for (let k = 0; k < 3; k++) gm[i * 4 + k] = sum[4 + k] / n;
      gs[i * 4] = sum[7] / n; gs[i * 4 + 1] = sum[8] / n;
      gm[i * 4 + 3] = sum[9] / n; next[i] = 1;
    }
    has = next;
  }
}
const tex = doc.getRoot().listMaterials()[0].getBaseColorTexture();
const { data, info: im } = await sharp(Buffer.from(tex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = im.width, H = im.height, sc = T / W;
const toLin = new Float32Array(256);
for (let i = 0; i < 256; i++) { const v = i / 255; toLin[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
const toSrgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
// EPS keeps the comparison steady where both are nearly black; any bigger and the picture's deep shadows come out grey
const EPS = 0.0025;
/**
 * At texel (x, y) of the full-size texture: what the picture shows (pic) and what the model shows (mod),
 * the change from one to the other in stops (at[0..2]) and how well the camera sees the texel (at[3], 0..1).
 */
const at = new Float32Array(4), pic = new Float32Array(3), mod = new Float32Array(3), shade = new Float32Array(2);
/** How well the last sampled texel is seen from behind on a thin part (0..1). */
let behind = 0;
function sample(x, y) {
  const fx = (x + 0.5) * sc - 0.5, fy = (y + 0.5) * sc - 0.5;
  const x0 = Math.max(0, Math.min(T - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(T - 2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
  at.fill(0); pic.fill(0); mod.fill(0); shade.fill(0); behind = 0;
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const j = ((y0 + (k >> 1)) * T + x0 + (k & 1)) * 4, a = gp[j + 3];
    if (a <= 0.005) continue;
    const wgt = (k & 1 ? tx : 1 - tx) * (k >> 1 ? ty : 1 - ty);
    sum += wgt; at[3] += ((a - 0.01) / 0.99) * wgt;
    for (let c = 0; c < 3; c++) { pic[c] += gp[j + c] * wgt; mod[c] += gm[j + c] * wgt; }
    shade[0] += gs[j] * wgt; shade[1] += gs[j + 1] * wgt; behind += gm[j + 3] * wgt;
  }
  if (sum <= 0) return false;
  at[3] /= sum; shade[0] /= sum; shade[1] /= sum; behind /= sum;
  for (let c = 0; c < 3; c++) {
    pic[c] /= sum; mod[c] /= sum;
    at[c] = Math.max(-5, Math.min(2.5, Math.log2((pic[c] + EPS) / (mod[c] + EPS))));
  }
  return true;
}
// What the picture did, on average, to each colour of the texture: for the texels it cannot see.
const B = 32, lut = new Float32Array(B * B * B * 3), cnt = new Float32Array(B * B * B);
const mean = [0, 0, 0]; let meanN = 0;
for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
  if (!sample(x, y) || at[3] < 0.85) continue;
  const i = (y * W + x) * 3, b = ((data[i] >> 3) * B + (data[i + 1] >> 3)) * B + (data[i + 2] >> 3);
  lut[b * 3] += at[0]; lut[b * 3 + 1] += at[1]; lut[b * 3 + 2] += at[2]; cnt[b]++;
  mean[0] += at[0]; mean[1] += at[1]; mean[2] += at[2]; meanN++;
}
if (!meanN) throw new Error("the picture's camera sees none of the texture");
for (let k = 0; k < 3; k++) mean[k] /= meanN;
// smooth it and fill the colours the camera never saw from their nearest neighbours
for (let pass = 0; pass < 40; pass++) {
  const l2 = new Float32Array(lut.length), c2 = new Float32Array(cnt.length);
  let empty = 0;
  for (let r = 0; r < B; r++) for (let gg = 0; gg < B; gg++) for (let b = 0; b < B; b++) {
    const i = (r * B + gg) * B + b;
    let s0 = 0, s1 = 0, s2 = 0, n = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) {
      const rr = r + dr, g2 = gg + dg, bb = b + db;
      if (rr < 0 || g2 < 0 || bb < 0 || rr >= B || g2 >= B || bb >= B) continue;
      const j = (rr * B + g2) * B + bb, wgt = dr === 0 && dg === 0 && db === 0 ? 4 : 1;
      s0 += lut[j * 3] * wgt; s1 += lut[j * 3 + 1] * wgt; s2 += lut[j * 3 + 2] * wgt; n += cnt[j] * wgt;
    }
    if (pass < 2 || cnt[i] === 0) { l2[i * 3] = s0; l2[i * 3 + 1] = s1; l2[i * 3 + 2] = s2; c2[i] = n; } else { l2[i * 3] = lut[i * 3]; l2[i * 3 + 1] = lut[i * 3 + 1]; l2[i * 3 + 2] = lut[i * 3 + 2]; c2[i] = cnt[i]; }
    if (c2[i] === 0) empty++;
  }
  lut.set(l2); cnt.set(c2);
  if (pass >= 2 && !empty) break;
}
for (let i = 0; i < cnt.length; i++) for (let k = 0; k < 3; k++) lut[i * 3 + k] = cnt[i] > 0 ? lut[i * 3 + k] / cnt[i] : mean[k];
const fromLut = new Float32Array(3);
function grade(r, gg, b) {
  const fr = Math.max(0, Math.min(B - 1.001, r / 8 - 0.5)), fg = Math.max(0, Math.min(B - 1.001, gg / 8 - 0.5)), fb = Math.max(0, Math.min(B - 1.001, b / 8 - 0.5));
  const r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb), tr = fr - r0, tg = fg - g0, tb = fb - b0;
  fromLut.fill(0);
  for (let k = 0; k < 8; k++) {
    const j = ((r0 + (k & 1)) * B + g0 + ((k >> 1) & 1)) * B + b0 + (k >> 2), wgt = (k & 1 ? tr : 1 - tr) * ((k >> 1) & 1 ? tg : 1 - tg) * (k >> 2 ? tb : 1 - tb);
    fromLut[0] += lut[j * 3] * wgt; fromLut[1] += lut[j * 3 + 1] * wgt; fromLut[2] += lut[j * 3 + 2] * wgt;
  }
}
// What the picture does with shape, beyond colour: on the texels it sees, how much darker or lighter
// it is than the colour table says, by how open the texel is and how far it faces up. A buried fold
// is darker, a shoulder top lighter. The back gets the same treatment, so it has the front's depth.
const OB = 16, UB = 8, relief = new Float32Array(OB * UB), reliefN = new Float32Array(OB * UB);
const cellOf = () => Math.min(OB - 1, Math.floor(shade[0] * OB)) * UB + Math.min(UB - 1, Math.floor(shade[1] * UB));
for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
  if (!sample(x, y) || at[3] < 0.85) continue;
  const i = (y * W + x) * 3;
  grade(data[i], data[i + 1], data[i + 2]);
  const c = cellOf();
  relief[c] += (at[0] - fromLut[0] + at[1] - fromLut[1] + at[2] - fromLut[2]) / 3; reliefN[c]++;
}
{
  const enough = 400; // texels; fewer than that and the cell borrows from its neighbours
  const val = new Float32Array(OB * UB), ok = new Uint8Array(OB * UB);
  for (let c = 0; c < OB * UB; c++) if (reliefN[c] >= enough) { val[c] = relief[c] / reliefN[c]; ok[c] = 1; }
  for (let pass = 0; pass < OB + UB && ok.includes(0); pass++) {
    const v2 = val.slice(), k2 = ok.slice();
    for (let o = 0; o < OB; o++) for (let u = 0; u < UB; u++) {
      const c = o * UB + u; if (ok[c]) continue;
      let n = 0, v = 0;
      for (const [po, pu] of [[o - 1, u], [o + 1, u], [o, u - 1], [o, u + 1]]) if (po >= 0 && pu >= 0 && po < OB && pu < UB && ok[po * UB + pu]) { n++; v += val[po * UB + pu]; }
      if (n) { v2[c] = v / n; k2[c] = 1; }
    }
    val.set(v2); ok.set(k2);
  }
  relief.set(val);
  const byOpen = Array.from({ length: OB }, (_, o) => { let v = 0, n = 0; for (let u = 0; u < UB; u++) { v += relief[o * UB + u] * reliefN[o * UB + u]; n += reliefN[o * UB + u]; } return n ? (v / n).toFixed(2) : "-"; });
  const byUp = Array.from({ length: UB }, (_, u) => { let v = 0, n = 0; for (let o = 0; o < OB; o++) { v += relief[o * UB + u] * reliefN[o * UB + u]; n += reliefN[o * UB + u]; } return n ? (v / n).toFixed(2) : "-"; });
  console.log(`what the picture adds for shape, in stops: buried -> open  ${byOpen.join(" ")};  facing down -> up  ${byUp.join(" ")}`);
}
function reliefAt() {
  const fo = Math.max(0, Math.min(OB - 1.001, shade[0] * OB - 0.5)), fu = Math.max(0, Math.min(UB - 1.001, shade[1] * UB - 0.5));
  const o = Math.floor(fo), u = Math.floor(fu), to = fo - o, tu = fu - u, c = o * UB + u;
  return Math.max(-2, Math.min(0.75, relief[c] * (1 - to) * (1 - tu) + relief[c + UB] * to * (1 - tu) + relief[c + 1] * (1 - to) * tu + relief[c + UB + 1] * to * tu));
}
const out = Buffer.alloc(W * H * 3);
let throughN = 0, coveredN = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = (y * W + x) * 3;
  grade(data[i], data[i + 1], data[i + 2]);
  const on = sample(x, y), w = on ? at[3] : 0, wb = on ? Math.min(behind, 1 - w) : 0, lift = on && w < 1 ? reliefAt() : 0;
  if (on) { coveredN++; if (wb > 0.5) throughN++; }
  for (let k = 0; k < 3; k++) {
    const t = toLin[data[i + k]];
    // away from the camera: the average change the picture made to this colour, and to this kind of place
    let away = t * Math.pow(2, fromLut[k] + lift);
    // a thin part, seen from behind: the picture's colour at the same spot, as on its near side
    if (wb > 0) away = Math.pow(pic[k] + 1e-4, wb) * Math.pow(away + 1e-4, 1 - wb) - 1e-4;
    let v = away;
    if (w > 0) {
      // Seen by the camera: the picture's own colour, with the texture's finer detail laid over it.
      // That detail is how far this texel is from the model's blurred look at the same spot. Where
      // Meshy drew what the picture does not have (another glyph, a bigger eye), the detail is large,
      // and limiting it lets the picture win instead of showing both.
      const d = Math.log2((t + EPS) / (mod[k] + EPS));
      const seen = Math.max(0, (pic[k] + EPS) * Math.pow(2, (detail > 0 ? detail * Math.tanh(d / detail) : 0)) - EPS);
      v = Math.pow(seen + 1e-4, w) * Math.pow(away + 1e-4, 1 - w) - 1e-4;
    }
    out[i + k] = toSrgb(Math.max(0, Math.min(1, v)));
  }
}
tex.setImage(await sharp(out, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer()).setMimeType("image/jpeg");
// The colours now carry the picture's own light and shade. The site reads this mark and shows the
// model as painted instead of lighting it a second time (scripts/make-chimp-renders.mjs).
const painted = doc.getRoot().listMaterials()[0];
painted.setExtras({ ...painted.getExtras(), painted: true });
await io.write(output, doc);
console.log(`thin parts painted through from the picture: ${((throughN / coveredN) * 100).toFixed(1)}% of the texture in use`);
console.log(`${output}  ${(statSync(output).size / 1e6).toFixed(1)} MB; average change away from the camera: ${mean.map((m) => m.toFixed(2)).join(" / ")} stops (r/g/b)`);

if (preview) {
  const after = await run(`window.unlit(${JSON.stringify(fit)}, "/out")`);
  const png = (d) => Buffer.from(d.split(",")[1], "base64");
  const pic = await sharp(reference).resize(1024, 1024).removeAlpha().png().toBuffer();
  const on = async (d) => sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#c9cbd0" } }).composite([{ input: await sharp(png(d)).resize(1024, 1024, { kernel: "lanczos3" }).png().toBuffer() }]).png().toBuffer();
  const b = await on(before), a = await on(after);
  writeFileSync(join(preview, "fit.json"), JSON.stringify(fit, null, 2));
  await sharp(a).toFile(join(preview, "after.png"));
  await sharp(b).toFile(join(preview, "before.png"));
  await sharp(await on(info.bentPicture)).toFile(join(preview, "picture-bent.png"));
  await sharp({ create: { width: 3072, height: 1024, channels: 3, background: "#000" } }).composite([{ input: pic, left: 0, top: 0 }, { input: b, left: 1024, top: 0 }, { input: a, left: 2048, top: 0 }]).jpeg({ quality: 90 }).toFile(join(preview, "picture-before-after.jpg"));
  const crop = async (buf, l, t, w, h) => sharp(buf).extract({ left: l, top: t, width: w, height: h }).resize(700, 700, { kernel: "lanczos3" }).toBuffer();
  const tiles = [];
  for (const [i, pch] of [[380, 20, 260, 260], [330, 330, 360, 360], [300, 640, 420, 360]].entries()) {
    tiles.push({ input: await crop(pic, ...pch), left: 0, top: i * 700 }, { input: await crop(a, ...pch), left: 700, top: i * 700 });
  }
  await sharp({ create: { width: 1400, height: 2100, channels: 3, background: "#000" } }).composite(tiles).jpeg({ quality: 90 }).toFile(join(preview, "picture-vs-after-close.jpg"));
  await sharp(out, { raw: { width: W, height: H, channels: 3 } }).resize(1400, 1400).jpeg({ quality: 85 }).toFile(join(preview, "texture.jpg"));
  console.log(`previews in ${preview}`);
}
ws.close();
chrome.kill();
server.close();
process.exit(0);
