// Shrinks artist/AI-made .glb models to web size for Astroworld.
//
//   node scripts/optimize-models.mjs <in.glb> <out.glb> [--texture 1024]
//   node scripts/optimize-models.mjs --manifest <manifest.json> [--only <id>,<id>]
//
// Manifest: { "sourceDir": "...", "outDir": "public/models/items",
//             "texture": 1024, "rootInPlace": false, "meshyClips": false,
//             "models": { "<id>": "<path under sourceDir>" } }
// rootInPlace: true for rigged characters (walk cycles play on the spot).
// meshyClips:  true adds the animations bought from Meshy for that model, when there are any
//              (scripts/meshy-animate.mjs keeps them in MATERIALS/meshy-api/anim/<id>/). They were
//              made on Meshy's own rig of the same body; scripts/transfer-clips.mjs carries them
//              onto the artists' rig, so the model keeps its skeleton and its own clips.
// A model given as "meshy:<name>" IS Meshy's rigged file of that name (the pets, which the
// artists delivered without a skeleton), with its clips renamed to their game names.
// A character remade from the art team's reference picture is left alone: its game file was
// built by scripts/meshy-character-build.mjs (its material is marked "painted"), and making it
// again from the manifest's file would put the old body back. Delete the game file to do that.
//
// What it does: drops duplicate/unused data, resizes every texture to at most
// --texture px and re-encodes it as WebP, then meshopt-compresses geometry
// (decoded in the browser with no extra download). Typical result: a 25-30 MB
// delivery becomes well under 1 MB. Uses the project's own sharp for images
// (the gltf-transform CLI's bundled image library fails on Windows).
// sharp MUST load before @gltf-transform/functions: that package pulls in an
// older nested sharp (via ndarray-pixels), and on Windows whichever native
// libvips loads first wins - loading ours second fails with ERR_DLOPEN_FAILED.
import sharp from "sharp";
import { readFileSync, statSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune, quantize, reorder, resample, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { transferClips } from "./transfer-clips.mjs";

/** Where scripts/meshy-animate.mjs keeps what Meshy made (not in the repo: raw downloads). */
const MESHY_ANIM = join(process.env.MESHY_RAW_DIR ?? join(homedir(), "OneDrive", "Desktop", "MATERIALS", "meshy-api"), "anim");

/** Meshy's animation files for a model, each with the game names of its clips in file order. */
function meshyFiles(name) {
  const dir = join(MESHY_ANIM, name);
  const statePath = join(dir, "state.json");
  if (!existsSync(statePath)) return [];
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  return Object.keys(state.anim ?? {})
    .map((key, i) => ({ file: join(dir, i === 0 ? "anim.glb" : `anim-${i + 1}.glb`), names: state.names?.[key] ?? [] }))
    .filter((f) => existsSync(f.file) && f.names.some(Boolean));
}

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

/**
 * Characters: pin the hips' horizontal position in every clip, so walk/run
 * cycles play on the spot. The game moves the character; root motion baked
 * into a clip would make the body drift away from where the server says the
 * player is. Vertical bob is kept. A death is left as it is: the body falls
 * back from where it stood and nothing moves it afterwards.
 */
function rootInPlace() {
  return (doc) => {
    for (const anim of doc.getRoot().listAnimations()) {
      if (/death/i.test(anim.getName())) continue;
      for (const ch of anim.listChannels()) {
        const node = ch.getTargetNode();
        if (ch.getTargetPath() !== "translation" || !node || !/hips$/i.test(node.getName())) continue;
        const out = ch.getSampler()?.getOutput();
        const a = out?.getArray();
        if (!a || a.length < 3) continue;
        const [x0, , z0] = [a[0], a[1], a[2]];
        const copy = a.slice();
        for (let i = 0; i < copy.length; i += 3) {
          copy[i] = x0;
          copy[i + 2] = z0;
        }
        out.setArray(copy);
      }
    }
  };
}

async function optimize(input, output, textureSize, { inPlace = false, clipsFor = null, renameFrom = null } = {}) {
  const doc = await io.read(input);
  if (renameFrom) {
    // Meshy's own file: its clips are in the order they were asked for.
    const clips = doc.getRoot().listAnimations();
    const names = meshyFiles(renameFrom)[0]?.names ?? [];
    if (names.length !== clips.length) throw new Error(`${clips.length} clips in the file but ${names.length} names for them`);
    clips.forEach((c, i) => (names[i] ? c.setName(names[i]) : c.dispose()));
  }
  for (const { file, names } of clipsFor ? meshyFiles(clipsFor) : []) {
    const from = await io.read(file);
    const clips = from.getRoot().listAnimations();
    if (names.length !== clips.length) throw new Error(`${file}: ${clips.length} clips but ${names.length} names for them`);
    // A clip with no name (null in state.json) was tried and not kept.
    const report = transferClips(doc, from, Object.fromEntries(clips.map((c, i) => [c.getName(), names[i]]).filter(([, to]) => to)));
    const worst = report.reduce((a, b) => (b.meanDriftPct > a.meanDriftPct ? b : a));
    console.log(`  + ${report.length} clips from Meshy (${report.map((r) => r.to).join(", ")}); furthest from Meshy's own: ${worst.to}, ${worst.meanDriftPct}% of the body's height on average`);
    // The joints are carried over exactly; what is measured here is how differently the two rigs
    // hang the mesh on them. Bodies in plain clothes land within 2.6% (44 of the 45). One in a
    // long dress and headdress lands at 3.9%: Meshy ties the cloth to other joints than the
    // artists did, and the game keeps the artists' way. Look at such a body once in the preview
    // (/astroworld/character-preview?id=...). The wrong file for a body would be far past 6%.
    if (worst.meanDriftPct > 3) console.log(`  ! LOOK AT THIS ONE: ${worst.to} is ${worst.meanDriftPct}% from Meshy's own, more than the usual 2.6%`);
    if (worst.meanDriftPct > 6) throw new Error(`clip ${worst.to} is ${worst.meanDriftPct}% off: not the same body?`);
  }
  if (inPlace) await doc.transform(rootInPlace());
  await doc.transform(
    dedup(),
    prune(),
    weld(),
    resample(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [textureSize, textureSize], quality: 85 }),
    reorder({ encoder: MeshoptEncoder }),
    quantize(),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  mkdirSync(dirname(output), { recursive: true });
  await io.write(output, doc);
  const mb = (f) => (statSync(f).size / 1e6).toFixed(2);
  console.log(`${output}  ${mb(input)} MB -> ${mb(output)} MB`);
}

/** Is the game file already there a remake? Its material says so, in the JSON at the front of the .glb. */
function remade(file) {
  if (!existsSync(file)) return false;
  const glb = readFileSync(file);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8"));
  return (json.materials ?? []).some((mat) => mat.extras?.painted);
}

const manifestPath = flag("--manifest");
if (manifestPath) {
  const m = JSON.parse(readFileSync(manifestPath, "utf8"));
  const only = flag("--only")?.split(",");
  for (const [id, rel] of Object.entries(m.models)) {
    if (only && !only.includes(id)) continue;
    if (remade(join(m.outDir, `${id}.glb`))) {
      console.log(`skip ${id}: a remake built by scripts/meshy-character-build.mjs (delete its game file to go back to the manifest's)`);
      continue;
    }
    try {
      const meshy = rel.startsWith("meshy:") ? rel.slice(6) : null;
      const input = meshy ? join(MESHY_ANIM, meshy, "anim.glb") : join(m.sourceDir, rel);
      await optimize(input, join(m.outDir, `${id}.glb`), m.texture ?? 1024, { inPlace: !!m.rootInPlace, clipsFor: m.meshyClips ? id : null, renameFrom: meshy });
    } catch (e) {
      console.log(`FAIL ${id}: ${e.message}`);
      process.exitCode = 1;
    }
  }
} else {
  const [input, output] = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  if (!input || !output) throw new Error("usage: optimize-models.mjs <in.glb> <out.glb> [--texture 1024]");
  await optimize(input, output, Number(flag("--texture", 1024)));
}
