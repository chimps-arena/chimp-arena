// Measures a building model before signs are placed on it: scales it to 12 m wide (base y=0, centred)
// and prints the front-most z per 0.25 m cell. SPAN_MAX=1 scales by the longer side instead.
// Usage: node scripts/model-tools/depth.mjs public/models/env/<name>.glb
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const { NodeIO, getBounds } = req("@gltf-transform/core");
const { ALL_EXTENSIONS } = req("@gltf-transform/extensions");
const { MeshoptDecoder } = req("meshoptimizer");
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const scene = doc.getRoot().listScenes()[0];
const b = getBounds(scene);
const k = 12 / Math.max(b.max[0] - b.min[0], process.env.SPAN_MAX ? b.max[2] - b.min[2] : 0);
const cx = (b.max[0] + b.min[0]) / 2, cz = (b.max[2] + b.min[2]) / 2;
const C = 0.25, grid = new Map();
const tmp = [0, 0, 0];
scene.traverse((node) => {
  const mesh = node.getMesh(); if (!mesh) return;
  const m = node.getWorldMatrix();
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute("POSITION");
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, tmp);
      const [x0, y0, z0] = tmp;
      const x = m[0]*x0 + m[4]*y0 + m[8]*z0 + m[12], y = m[1]*x0 + m[5]*y0 + m[9]*z0 + m[13], z = m[2]*x0 + m[6]*y0 + m[10]*z0 + m[14];
      const X = (x - cx) * k, Y = (y - b.min[1]) * k, Z = (z - cz) * k;
      const key = `${Math.floor(X / C)},${Math.floor(Y / C)}`;
      if (!grid.has(key) || grid.get(key) < Z) grid.set(key, Z);
    }
  }
});
console.log("size m:", ((b.max[0]-b.min[0])*k).toFixed(2), ((b.max[1]-b.min[1])*k).toFixed(2), ((b.max[2]-b.min[2])*k).toFixed(2));
const q = (x, y) => grid.get(`${Math.floor(x / C)},${Math.floor(y / C)}`);
// Print front depth (z, metres) every 0.5 m: rows y from top, columns x -6..6.
const xs = []; for (let x = -6; x < 6; x += 0.5) xs.push(x);
console.log("  y|x " + xs.map((x) => x.toFixed(1).padStart(5)).join(""));
for (let y = 13; y >= 0; y -= 0.5) console.log(y.toFixed(1).padStart(5) + " " + xs.map((x) => { const v = Math.max(q(x + 0.0, y) ?? -99, q(x + 0.25, y) ?? -99, q(x, y + 0.25) ?? -99, q(x + 0.25, y + 0.25) ?? -99); return v < -50 ? "    ." : v.toFixed(1).padStart(5); }).join(""));
