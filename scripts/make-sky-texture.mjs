// Makes the game's picture of the night sky: the Milky Way as it really is.
//
//   node scripts/make-sky-texture.mjs <star map .jpg>
//
// The map is NASA's "Deep Star Maps 2020" (svs.gsfc.nasa.gov/4851), the whole sky in one picture,
// in celestial coordinates ("starmap_2020_4k_print.jpg"). NASA pictures are free to use; the
// credit they ask for is "NASA/Goddard Space Flight Center Scientific Visualization Studio".
//
// Out: public/astroworld/sky/milky-way.webp, 2048 x 1024. That is soft for single stars (the game
// draws its own sharp ones on top) and plenty for the glow of the galaxy, at 8 MB on the graphics
// chip where the full 4096 would take 34. Drawn on High graphics only (world.tsx).
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const [src] = process.argv.slice(2);
if (!src) throw new Error("usage: make-sky-texture.mjs <star map .jpg>");
const dir = join("public", "astroworld", "sky");
mkdirSync(dir, { recursive: true });
const out = join(dir, "milky-way.webp");
await sharp(src).resize(2048, 1024).webp({ quality: 78 }).toFile(out);
console.log(`${out}  ${(statSync(out).size / 1024).toFixed(0)} KB`);
