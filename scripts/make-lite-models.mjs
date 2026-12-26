// Phone-sized copies of every model in the game: characters, rifles, tools, vehicles,
// items, pets, buildings. And of the pictures the world hangs on its own (PICTURES below).
//
//   node scripts/make-lite-models.mjs            (all of them)
//   node scripts/make-lite-models.mjs <dir> ...  (only these folders; the list still covers all)
//   then: node scripts/check-models.mjs          (lists the character copies in index.json)
//
// The game's models carry 1024 px pictures, three to a character: colour,
// bumps, shine. On Low graphics (every phone) the game draws only the colour
// one, and shrinks it to 512 px on the device (components/astroworld/
// texture-budget.ts). That still means downloading all three at full size
// first: about 0.6 MB a character, on mobile data, at the start of every match.
//
// This writes a second copy of each model into a "lite" folder beside it:
// same shape, same skeleton, but only the pictures Low draws (colour, glow),
// at 512 px, and for characters only the animation clips the game plays.
// About a third of the download, and nothing left for the phone to shrink.
// The game picks the copy on Low and the original on High. The originals are
// not touched.
//
// It also writes components/astroworld/lite-models.json, the list of models
// that have a copy: `modelFile()` in texture-budget.ts reads it, so a model
// without a copy simply loads as it is.
//
// Pictures: a kiosk's cover or a diner's window is a plain picture file, drawn
// at 512 px on Low like everything else. Without a copy the phone downloads it
// full size and shrinks it itself, which costs it more than the download did.
// Their copies go in the same kind of "lite" folder, into the same list
// (`pictureFile()` reads it).
//
// Run it again whenever a model or picture in these folders is added or replaced.
// sharp MUST load before @gltf-transform/functions (see optimize-models.mjs).
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, textureCompress } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
// The game's own rule for which clip plays which move (Node reads the .ts file directly).
import { mapClips } from "../shared/src/model-clips.ts";

const SIZE = 512;
const ALL = ["characters", "weapons", "tools", "vehicles", "items", "pets", "env"].map((d) => `public/models/${d}`);
/** Folders of pictures the 3D world shows (news.tsx, astroburger.tsx). */
const PICTURES = ["public/astroworld/news", "public/astroworld/astroburger"];
const isPicture = (n) => /\.(webp|jpe?g|png)$/i.test(n);
/** The pictures of a folder that the world draws. Of an issue of the news that is its cover and the clip's poster; the pages are only read, full size. */
function worldPictures(dir) {
  const all = readdirSync(dir).filter(isPicture).sort();
  const index = join(dir, "index.json");
  if (!existsSync(index)) return all;
  const news = JSON.parse(readFileSync(index, "utf8"));
  const shown = [news.pages?.[0]?.file, news.breaking?.poster];
  return all.filter((f) => shown.includes(f));
}
const ASKED = process.argv.length > 2 ? process.argv.slice(2).map((d) => d.replace(/\\/g, "/").replace(/\/$/, "")) : [...ALL, ...PICTURES];
const DIRS = ASKED.filter((d) => !PICTURES.includes(d));
const LIST = "components/astroworld/lite-models.json";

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

/**
 * Characters: take out the animation clips no move of the game asks for. The artists' files carry
 * two of them, a hammer swing and an 8-second victory dance: about 27 KB of every character's
 * download, on mobile data, six characters to a match. Asked of the same rule the game uses
 * (shared/src/model-clips.ts), so a clip the game starts playing is kept from the next run on.
 * The full-size originals keep everything.
 */
function playedClipsOnly() {
  return (doc) => {
    const clips = doc.getRoot().listAnimations();
    const played = new Set(Object.values(mapClips(clips.map((c) => c.getName()))));
    for (const clip of clips) {
      if (played.has(clip.getName())) continue;
      // The keyframes hang off the channels and samplers: without these two lines prune() keeps them.
      for (const c of clip.listChannels()) c.dispose();
      for (const sm of clip.listSamplers()) sm.dispose();
      clip.dispose();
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
      const people = dir.endsWith("/characters") ? [playedClipsOnly()] : [];
      await doc.transform(colourOnly(), ...people, prune(), textureCompress({ encoder: sharp, targetFormat: "webp", resize: [SIZE, SIZE], quality: 82 }));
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
for (const dir of ASKED.filter((d) => PICTURES.includes(d))) {
  const out = join(dir, "lite");
  mkdirSync(out, { recursive: true });
  for (const f of worldPictures(dir)) {
    try {
      const { width = 0, height = 0 } = await sharp(join(dir, f)).metadata();
      // Already phone-sized: no copy, the game loads the picture itself.
      if (Math.max(width, height) <= SIZE) continue;
      const small = sharp(join(dir, f)).resize({ width: SIZE, height: SIZE, fit: "inside" });
      // Same kind of file under the same name, so the copy's address is the original's with /lite/ in it.
      if (/\.webp$/i.test(f)) small.webp({ quality: 82 });
      else if (/\.png$/i.test(f)) small.png();
      else small.jpeg({ quality: 82, mozjpeg: true });
      await small.toFile(join(out, f));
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

// The list is made from what is on disk, in every folder, so a run on one folder cannot drop the others.
const have = [];
for (const dir of ALL) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".glb")).sort()) {
    if (existsSync(join(dir, "lite", f))) have.push(`/${dir.replace(/^public\//, "")}/${f}`);
  }
}
for (const dir of PICTURES) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter(isPicture).sort()) {
    if (existsSync(join(dir, "lite", f))) have.push(`/${dir.replace(/^public\//, "")}/${f}`);
  }
}
writeFileSync(LIST, JSON.stringify(have, null, 1) + "\n");
console.log(`${have.length} models and pictures listed in ${LIST}`);
process.exit(failed ? 1 : 0);
