// Recolours the pale skin on a Meshy character's head to the chimp brown of its NFT art.
// Meshy's texture step reads a dark face under a hood as "in shadow" and lightens it to beige.
//   (run from aw)  node <this> <in.glb> <out.glb> [--from 0.83] [--preview <dir>]
// Only texels that belong to the head (triangles above --from of the figure's height) AND have a
// pale skin colour are touched; fur, mask, eyes and cloth keep their own colour.
import sharp from "sharp";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { join } from "node:path";

const args = process.argv.slice(2);
const [src, out] = args;
const flag = (n, f) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : f);
const from = Number(flag("--from", "0.83"));
const preview = flag("--preview");

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const pos = prim.getAttribute("POSITION");
const uv = prim.getAttribute("TEXCOORD_0");
const idx = prim.getIndices();
const tex = prim.getMaterial().getBaseColorTexture();
const { data, info } = await sharp(Buffer.from(tex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;

let minY = Infinity, maxY = -Infinity;
const p = [];
for (let i = 0; i < pos.getCount(); i++) {
  pos.getElement(i, p);
  if (p[1] < minY) minY = p[1];
  if (p[1] > maxY) maxY = p[1];
}
const cut = minY + (maxY - minY) * from;

// 1. which texels belong to the head
const head = new Uint8Array(W * H);
const a = [], b = [], c = [], ua = [], ub = [], uc = [];
let tris = 0;
for (let t = 0; t < idx.getCount(); t += 3) {
  const i0 = idx.getScalar(t), i1 = idx.getScalar(t + 1), i2 = idx.getScalar(t + 2);
  pos.getElement(i0, a); pos.getElement(i1, b); pos.getElement(i2, c);
  if (a[1] < cut || b[1] < cut || c[1] < cut) continue;
  tris++;
  uv.getElement(i0, ua); uv.getElement(i1, ub); uv.getElement(i2, uc);
  const x0 = ua[0] * W, y0 = ua[1] * H, x1 = ub[0] * W, y1 = ub[1] * H, x2 = uc[0] * W, y2 = uc[1] * H;
  const loX = Math.max(0, Math.floor(Math.min(x0, x1, x2)) - 1), hiX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)) + 1);
  const loY = Math.max(0, Math.floor(Math.min(y0, y1, y2)) - 1), hiY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)) + 1);
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-9) continue;
  for (let y = loY; y <= hiY; y++) {
    for (let x = loX; x <= hiX; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area;
      const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
      const w2 = 1 - w0 - w1;
      // a little slack so the texels on an island's edge (which the renderer blends in) are covered too
      if (w0 >= -0.6 && w1 >= -0.6 && w2 >= -0.6) head[y * W + x] = 1;
    }
  }
}

// 2. of those, how much each one is pale skin (0..1)
const skin = new Float32Array(W * H);
let n = 0;
for (let i = 0; i < W * H; i++) {
  if (!head[i]) continue;
  const r = data[i * 3] / 255, g = data[i * 3 + 1] / 255, bl = data[i * 3 + 2] / 255;
  const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), d = mx - mn;
  if (mx < 0.32 || d < 0.02) continue; // fur, mask, shadow, pure grey
  const sat = d / mx;
  let hue = mx === r ? ((g - bl) / d) % 6 : mx === g ? (bl - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  // beige to pink: red leads, green next, never the cloth's olive (hue 45+) nor the eyes' violet (250-320)
  const hueOk = hue <= 40 || hue >= 335;
  if (!hueOk || sat < 0.07 || sat > 0.6 || r < g) continue;
  // ease in at the edges of the range so there is no hard line
  const k = Math.min(1, (mx - 0.32) / 0.12) * Math.min(1, (sat - 0.07) / 0.05) * Math.min(1, hue <= 40 ? (40 - hue) / 6 : (hue - 335) / 6 + 0.2);
  skin[i] = Math.max(0, Math.min(1, k));
  n++;
}

// 3. soften the mask by 1 texel (3x3 mean, kept inside the head) and recolour
const soft = new Float32Array(W * H);
for (let y = 1; y < H - 1; y++) {
  for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!head[i]) continue;
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += skin[i + dy * W + dx];
    soft[i] = s / 9;
  }
}
// The NFT's skin: mid brown where lit, deep brown in the creases.
const TINT = [0.56, 0.36, 0.26];
const outPx = Buffer.from(data);
for (let i = 0; i < W * H; i++) {
  const k = soft[i];
  if (k <= 0) continue;
  const r = data[i * 3] / 255, g = data[i * 3 + 1] / 255, bl = data[i * 3 + 2] / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  const shade = Math.pow(Math.min(1, lum / 0.74), 1.45); // creases get deeper, highlights stay readable
  for (let ch = 0; ch < 3; ch++) {
    const was = data[i * 3 + ch] / 255;
    const now = Math.min(1, TINT[ch] * shade * 1.05);
    outPx[i * 3 + ch] = Math.round((was * (1 - k) + now * k) * 255);
  }
}
console.log(`head triangles ${tris}, skin texels ${n} of ${W * H} (${((n / (W * H)) * 100).toFixed(2)}%)`);

tex.setImage(await sharp(outPx, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer()).setMimeType("image/jpeg");
await io.write(out, doc);
if (preview) {
  const mask = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = head[i] ? 60 + Math.round(soft[i] * 195) : 0;
  await sharp(mask, { raw: { width: W, height: H, channels: 1 } }).resize(1400, 1400).png().toFile(join(preview, "skin-mask.png"));
  await sharp(outPx, { raw: { width: W, height: H, channels: 3 } }).resize(1400, 1400).jpeg({ quality: 88 }).toFile(join(preview, "base-fixed.jpg"));
}
