// The homepage cast: three characters' NFT art, cut to fit the tall slanted
// frames at the top of the homepage and saved in several sizes.
//
//   node scripts/make-hero-art.mjs
//
// Reads the art team's 1024 px originals (the NFT Characters delivery, unpacked
// under ../astro-resources/materials) and writes
//
//   public/home/cast/<id>-<width>.webp
//
// in the widths of components/home/hero-widths.json, which app/page.tsx reads
// too. Why several widths, and why these: see HERO_SIZES in app/page.tsx.
// To show another character, change CAST here and in app/page.tsx and run it.
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "../astro-resources/materials/NFT Characters";
const OUT = "public/home/cast";
/** Width to height of the files. The frames are narrower than this on every screen (.cast in app/globals.css). */
const ASPECT = 0.6;
/** `x`: where the character stands across the picture, 0 at the left edge and 1 at the right. The cut is centred there. */
const CAST = {
  "deezy-chimp": { file: "Rare/deezy_chimp.png", x: 0.5 },
  "kill-boy-tommy": { file: "One of One/Kill Boy Tommy.png", x: 0.5 },
  "alena-the-wrench": { file: "Common/Alena The Wrench.png", x: 0.53 },
};
const WIDTHS = JSON.parse(readFileSync("components/home/hero-widths.json", "utf8"));

mkdirSync(OUT, { recursive: true });
for (const [id, { file, x }] of Object.entries(CAST)) {
  const from = join(SOURCE, file);
  if (!existsSync(from)) throw new Error(`${from} is missing: unpack the art team's "NFT Characters.zip" there`);
  const { width, height } = await sharp(from).metadata();
  const cut = Math.round(height * ASPECT);
  const left = Math.max(0, Math.min(width - cut, Math.round(x * width - cut / 2)));
  const strip = await sharp(from).extract({ left, top: 0, width: cut, height }).png().toBuffer();
  const made = [];
  for (const w of WIDTHS) {
    const to = `${OUT}/${id}-${w}.webp`;
    await sharp(strip).resize(w, Math.round(w / ASPECT), { kernel: "lanczos3" }).webp({ quality: 75, effort: 6 }).toFile(to);
    if (w > cut) throw new Error(`${w} is wider than the art itself (${cut}): an enlarged copy looks no sharper, it only weighs more`);
    made.push(`${w}: ${(statSync(to).size / 1024).toFixed(0)} KB`);
  }
  console.log(`${id}  cut ${cut} x ${height} from ${width} x ${height}  ->  ${made.join(", ")}`);
}
