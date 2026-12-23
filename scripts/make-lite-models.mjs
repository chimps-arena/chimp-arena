// Phone-sized copies of the models a match needs: the characters and the rifles.
//
//   node scripts/make-lite-models.mjs            (all of them)
//   node scripts/make-lite-models.mjs <dir> ...  (only these folders)
//   then: node scripts/check-models.mjs          (lists the character copies in index.json)
//
// The game's models carry 1024 px pictures, three to a character: colour,
// bumps, shine. On Low graphics (every phone) the game draws only the colour
// one, and shrinks it to 512 px on the device (components/astroworld/
// texture-budget.ts). That still means downloading all three at full size
// first: about 0.6 MB a character, on mobile data, at the start of every match.
//
// This writes a second copy of each model into a "lite" folder beside it:
// same shape, same skeleton, same animation clips, but only the pictures Low
// draws (colour, glow), at 512 px. About a fifth of the download, and nothing
// left for the phone to shrink. The game picks the copy on Low and the
// original on High. The originals are not touched.
//
// Run it again whenever a model in these folders is added or replaced.
// sharp MUST load before @gltf-transform/functions (see optimize-models.mjs).
import sharp from "sharp";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, textureCompress } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";

const SIZE = 512;
const DIRS = process.argv.length > 2 ? process.argv.slice(2) : ["public/models/characters", "public/models/weapons"];

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

/** Take away the pictures Low's materials never draw (components/astroworld/low-materials.ts). */
function colourOnly() {
  return (doc) => {
    for (const m of doc.getRoot().listMaterials()) {
      m.setNormalTexture(null);
      m.setOcclusionTexture(null);
      m.setMetallicRoughnessTexture(null);
    }
  };
}

let before = 0;
let after = 0;
let failed = 0;
for (const dir of DIRS) {
  const out = join(dir, "lite");
  mkdirSync(out, { recursive: true });
  for (const f of readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".glb")).sort()) {
    try {
      const doc = await io.read(join(dir, f));
      // Geometry, skin and clips pass through as they are: they were welded, resampled and
      // quantized when the model was first made (optimize-models.mjs), and doing it twice only loses detail.
      await doc.transform(colourOnly(), prune(), textureCompress({ encoder: sharp, targetFormat: "webp", resize: [SIZE, SIZE], quality: 82 }));
      await io.write(join(out, f), doc);
      const a = statSync(join(dir, f)).size;
      const b = statSync(join(out, f)).size;
      before += a;
      after += b;
      console.log(`${join(out, f).replace(/\\/g, "/")}  ${(a / 1024).toFixed(0)} KB -> ${(b / 1024).toFixed(0)} KB`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${join(dir, f)}: ${e.message}`);
    }
  }
}
console.log(`\n${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB${failed ? `, ${failed} failed` : ""}`);
process.exit(failed ? 1 : 0);
