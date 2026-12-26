// Turns Meshy's rigged remake into web-size files.
//   node scripts/meshy-character-build.mjs <anim dir> <full-detail .glb> <out dir> <id>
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
import { applyShape, frameTo, readShapes } from "./meshy-character-shape.mjs";

const [animDir, full, outDir, id] = process.argv.slice(2);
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

async function write(doc, file, textureSize, ratio) {
  const steps = [dedup(), prune(), weld(), resample()];
  if (ratio < 1) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.002, lockBorder: false }));
  steps.push(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [textureSize, textureSize], quality: 88 }), reorder({ encoder: MeshoptEncoder }), quantize());
  await doc.transform(...steps);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await io.write(file, doc);
  const tris = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
  console.log(`${file}: ${tris} triangles, ${textureSize} px, ${(statSync(file).size / 1e6).toFixed(2)} MB, clips ${doc.getRoot().listAnimations().map((a) => a.getName()).join(", ")}`);
}

if (shapes.length) console.log(`shape from ${shapeFile}: ${shapes.length} rounds`);
await write(await load(), join(outDir, `${id}-site.glb`), 2048, 1);
await write(await load(), join(outDir, `${id}-game.glb`), 1024, 0.15);
