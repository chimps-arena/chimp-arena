// Makes the game's ground pictures from a scanned moon surface.
//
//   node scripts/make-ground-texture.mjs <shading (AO) .jpg> <normal (OpenGL) .jpg>
//
// The scan is "Moon 02" from Poly Haven (polyhaven.com/a/moon_02), licence CC0: free for any use,
// no credit needed. Download the 1k JPGs "AO" and "nor_gl" from that page and pass them here.
// (Its colour picture is not used: moon dust is one even grey, 1.4 parts in 255 from end to end.
// What the eye reads as ground is the shade in the pits and the way the bumps catch the light.)
//
// Out, in public/astroworld/ground/:
//   regolith.webp         the surface's light and dark only, no colour of its own: the game colours
//                         the ground itself (violet in the Core, red rock in the Belt...), and this
//                         is multiplied in. Its average is half brightness in linear light, so the
//                         game doubles its own colour (see lunar-ground.tsx).
//   regolith-normal.webp  the bumps, so the surface catches the lamps as rough ground does.
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const [colour, normal] = process.argv.slice(2);
if (!colour || !normal) throw new Error("usage: make-ground-texture.mjs <shading (AO) .jpg> <normal .jpg>");
const OUT = join("public", "astroworld", "ground");
const SIZE = 1024;
mkdirSync(OUT, { recursive: true });

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

const { data, info } = await sharp(colour).resize(SIZE, SIZE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const light = new Float64Array(info.width * info.height);
let sum = 0;
for (let i = 0; i < light.length; i++) {
  const l = 0.2126 * toLinear(data[i * 3] / 255) + 0.7152 * toLinear(data[i * 3 + 1] / 255) + 0.0722 * toLinear(data[i * 3 + 2] / 255);
  light[i] = l;
  sum += l;
}
const mean = sum / light.length;
const grey = Buffer.alloc(light.length);
let clipped = 0;
for (let i = 0; i < light.length; i++) {
  const v = (light[i] / mean) * 0.5;
  if (v > 1) clipped++;
  grey[i] = Math.round(toSrgb(Math.min(1, v)) * 255);
}
const colourOut = join(OUT, "regolith.webp");
await sharp(grey, { raw: { width: info.width, height: info.height, channels: 1 } }).webp({ quality: 82 }).toFile(colourOut);

const normalOut = join(OUT, "regolith-normal.webp");
// 80 is where the file stops shrinking much (340 KB; 267 KB at 70) and the bumps still read cleanly.
await sharp(normal).resize(SIZE, SIZE).removeAlpha().webp({ quality: 80 }).toFile(normalOut);

console.log(`${colourOut}  ${(statSync(colourOut).size / 1024).toFixed(0)} KB  (${((clipped / light.length) * 100).toFixed(2)}% of it brighter than the picture can hold)`);
console.log(`${normalOut}  ${(statSync(normalOut).size / 1024).toFixed(0)} KB`);
