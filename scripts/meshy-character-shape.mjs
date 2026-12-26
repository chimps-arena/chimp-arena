// Moves a model's vertices so that, seen from the reference picture's camera, each part of the
// body sits where the picture has it. Used by meshy-character-art.mjs (which measures how far off
// the model is, and saves that as a "shape" beside its output) and by meshy-character-build.mjs
// (which gives the rigged copy of the same model the same shape).
//
// A shape is one round of measuring: a coarse grid over the camera's view (g x g cells over n x n
// pixels) holding, for each cell, how many pixels to the right and down the picture has what the
// model shows there. Every vertex is moved sideways and up or down by what its cell says, front
// and back alike, so the body keeps its thickness. Rounds are applied in the order measured.
import { readFileSync, writeFileSync } from "node:fs";

/** The world matrix of the node that carries the mesh (column-major, as glTF stores it). */
export function meshWorld(doc) {
  const node = doc.getRoot().listNodes().find((n) => n.getMesh());
  if (!node) throw new Error("no mesh in the model");
  return Array.from(node.getWorldMatrix());
}

/** The box around every vertex of `doc`, in the frame `world` puts them in: { min, max }. */
export function worldBox(doc, world) {
  const m = world, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const arr = prim.getAttribute("POSITION")?.getArray();
    if (!arr) continue;
    for (let k = 0; k < arr.length; k += 3) {
      const x = arr[k], y = arr[k + 1], z = arr[k + 2];
      const w = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
      for (let a = 0; a < 3; a++) { if (w[a] < min[a]) min[a] = w[a]; if (w[a] > max[a]) max[a] = w[a]; }
    }
  }
  return { min, max };
}

/**
 * The matrix that puts another copy of the same body into the frame a shape was measured in.
 * Meshy's rig returns the body resized to 1.7 m and standing on the ground: same mesh, other size
 * and place. `box` is the measured model's box (worldBox, before any shape was applied).
 */
export function frameTo(doc, box) {
  const own = worldBox(doc, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const k = (box.max[1] - box.min[1]) / (own.max[1] - own.min[1]);
  // the two boxes must be the same shape, or this is not the same body
  for (const a of [0, 2]) {
    const off = Math.abs((own.max[a] - own.min[a]) * k - (box.max[a] - box.min[a])) / (box.max[a] - box.min[a]);
    if (off > 0.01) throw new Error(`the rigged body is not the measured one resized: its box differs by ${(off * 100).toFixed(1)}% on axis ${a}`);
  }
  return [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, box.min[0] - own.min[0] * k, box.min[1] - own.min[1] * k, box.min[2] - own.min[2] * k, 1];
}

/**
 * Applies one shape to every vertex of `doc`. `shape.world` puts the vertices into the frame the
 * shape was measured in: the mesh's own world matrix for the measured model, frameTo() for a copy.
 * Returns how far vertices moved, in the model's units (metres): { mean, max }.
 */
export function applyShape(doc, shape) {
  const { n, g, field, clip: e, yaw, camZ, sd, world: m } = shape;
  const c = Math.cos(yaw), s = Math.sin(yaw), cell = n / g;
  // the inverse of the world matrix's turning-and-scaling part: world directions back to the mesh's own
  const a = m[0], b = m[4], cc = m[8], d = m[1], ee = m[5], f = m[9], gg = m[2], h = m[6], i = m[10];
  const det = a * (ee * i - f * h) - b * (d * i - f * gg) + cc * (d * h - ee * gg);
  const inv = [(ee * i - f * h) / det, (cc * h - b * i) / det, (b * f - cc * ee) / det, (f * gg - d * i) / det, (a * i - cc * gg) / det, (cc * d - a * f) / det, (d * h - ee * gg) / det, (b * gg - a * h) / det, (a * ee - b * d) / det];
  const seen = new Set();
  let sum = 0, max = 0, count = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const acc = prim.getAttribute("POSITION");
    if (!acc || seen.has(acc)) continue;
    seen.add(acc);
    const arr = acc.getArray().slice();
    for (let k = 0; k < arr.length; k += 3) {
      const x = arr[k], y = arr[k + 1], z = arr[k + 2];
      const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
      // as the camera's page turned the model (about the upright axis)
      const X = c * wx + s * wz, Y = wy, Z = -s * wx + c * wz;
      const cw = e[3] * X + e[7] * Y + e[11] * Z + e[15];
      const px = (((e[0] * X + e[4] * Y + e[8] * Z + e[12]) / cw) * 0.5 + 0.5) * n;
      const py = (1 - (((e[1] * X + e[5] * Y + e[9] * Z + e[13]) / cw) * 0.5 + 0.5)) * n;
      const fx = Math.max(0, Math.min(g - 1.001, px / cell - 0.5)), fy = Math.max(0, Math.min(g - 1.001, py / cell - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, j = (y0 * g + x0) * 2;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const u = field[j] * w00 + field[j + 2] * w10 + field[j + g * 2] * w01 + field[j + g * 2 + 2] * w11;
      const v = field[j + 1] * w00 + field[j + 3] * w10 + field[j + g * 2 + 1] * w01 + field[j + g * 2 + 3] * w11;
      // pixels to metres at this vertex's distance from the camera; the picture's "down" is the model's "down"
      const per = (camZ - Z) / sd;
      const dX = u * per, dY = -v * per;
      const dwx = c * dX, dwy = dY, dwz = s * dX;
      arr[k] = x + inv[0] * dwx + inv[1] * dwy + inv[2] * dwz;
      arr[k + 1] = y + inv[3] * dwx + inv[4] * dwy + inv[5] * dwz;
      arr[k + 2] = z + inv[6] * dwx + inv[7] * dwy + inv[8] * dwz;
      const moved = Math.hypot(dX, dY);
      sum += moved; count++; if (moved > max) max = moved;
    }
    acc.setArray(arr);
  }
  return { mean: sum / Math.max(1, count), max };
}

export function writeShapes(path, shapes) {
  writeFileSync(path, JSON.stringify(shapes.map((sh) => ({ ...sh, field: Buffer.from(sh.field.buffer, sh.field.byteOffset, sh.field.byteLength).toString("base64") }))));
}

export function readShapes(path) {
  return JSON.parse(readFileSync(path, "utf8")).map((sh) => {
    const bytes = Buffer.from(sh.field, "base64");
    return { ...sh, field: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) };
  });
}
