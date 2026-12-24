// Small square portraits for the game: name tags, the kill feed, the start screen.
//
//   node scripts/make-game-faces.mjs
//
// A character's picture (public/nft-thumbs, 800 px, about 125 KB) is made for
// the site's NFT cards. The game shows it at 24 to 56 px beside a name, once
// for every player in a match: six fighters meant 750 KB of pictures drawn the
// size of a fingernail. This writes a 192 px square copy of each (about 8 KB)
// to public/astroworld/faces/<character id>.webp and records it as "face" in
// shared/src/characters.json. The character picker keeps the big picture.
//
// Run it after scripts/make-world-characters.mjs (which rebuilds that list).
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";

const LIST = "shared/src/characters.json";
const OUT = "public/astroworld/faces";
const SIZE = 192;

mkdirSync(OUT, { recursive: true });
const characters = JSON.parse(readFileSync(LIST, "utf8"));
let before = 0;
let after = 0;
let missing = 0;
for (const c of characters) {
  const from = `public${c.image}`;
  if (!c.image?.startsWith("/") || !existsSync(from)) {
    console.log(`skip ${c.id}: no picture at ${from}`);
    delete c.face;
    missing++;
    continue;
  }
  const to = `${OUT}/${c.id}.webp`;
  // Cropped to the centre square, the same crop the game's name tags made from the big picture.
  await sharp(from).resize(SIZE, SIZE, { fit: "cover" }).webp({ quality: 80 }).toFile(to);
  before += statSync(from).size;
  after += statSync(to).size;
  // Rebuilt so "face" sits right after "image".
  const { id, name, tier, image, ...rest } = c;
  delete rest.face;
  for (const k of Object.keys(c)) delete c[k];
  Object.assign(c, { id, name, tier, image, face: `/astroworld/faces/${id}.webp`, ...rest });
}
writeFileSync(LIST, JSON.stringify(characters, null, 2) + "\n");
console.log(`${characters.length - missing} faces in ${OUT}: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB${missing ? `, ${missing} skipped` : ""}`);
