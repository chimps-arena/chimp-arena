/**
 * Founders Club II (core-founders-club-2): the signs, banners and kiosk plates
 * from the NFT art as sharp canvas textures. Spelling and colours follow
 * docs/property-details/founders-club-2.md; change both together.
 * Drawing helpers are shared with the Neon Cantina (neon-cantina-signs.ts).
 */
import { canvas, crown, finish, hud } from "./neon-cantina-signs";

const GOLD = "#f2c66b";
const GOLD_HOT = "#ffe3a3";
const SERIF = "Georgia, 'Times New Roman', serif";

export const CHIMP_CLUB = {
  title: "CHIMP CLUB",
  tagline: ["MUSIC", "PEOPLE", "CULTURE"],
  banner: ["CHIMP", "ARENA"],
};

/** Warm gold lettering with a soft halo, like lit brass letters on dark glass. */
function goldText(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, font: string, weight = 700, spacing = 0) {
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
  const grad = g.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  grad.addColorStop(0, GOLD_HOT);
  grad.addColorStop(0.55, GOLD);
  grad.addColorStop(1, "#c8923a");
  g.shadowColor = "#ffb648";
  g.shadowBlur = size * 0.28;
  g.fillStyle = grad;
  g.fillText(text, x, y);
  g.shadowBlur = 0;
  (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = "0px";
}

/** Main sign: gold crown, CHIMP CLUB, MUSIC  PEOPLE  CULTURE, on dark glass in a thin gold frame. */
export function clubSign(img: HTMLImageElement) {
  const [c, g] = canvas(2048, 1000);
  const bg = g.createLinearGradient(0, 0, 0, c.height);
  bg.addColorStop(0, "#0c0a12");
  bg.addColorStop(1, "#15101c");
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(242,198,107,0.75)";
  g.lineWidth = 8;
  g.strokeRect(22, 22, c.width - 44, c.height - 44);
  crown(g, img, 1024, 300, 560, "#ffb648", GOLD);
  goldText(g, CHIMP_CLUB.title, 1024, 640, 230, SERIF, 700, 10);
  goldText(g, CHIMP_CLUB.tagline.join("      "), 1024, 855, 84, hud(), 600, 14);
  return finish(c);
}

/** Magenta cloth banner: pink crown over CHIMP ARENA. */
export function clubBanner(img: HTMLImageElement) {
  const [c, g] = canvas(512, 1280);
  const cloth = g.createLinearGradient(0, 0, c.width, c.height);
  cloth.addColorStop(0, "#7a1458");
  cloth.addColorStop(0.5, "#64104a");
  cloth.addColorStop(1, "#4d0b3b");
  g.fillStyle = cloth;
  g.fillRect(0, 0, c.width, c.height);
  // soft vertical folds
  for (let i = 0; i < 6; i++) {
    const x = 40 + i * 86;
    const fold = g.createLinearGradient(x, 0, x + 60, 0);
    fold.addColorStop(0, "rgba(0,0,0,0)");
    fold.addColorStop(0.5, "rgba(0,0,0,0.16)");
    fold.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = fold;
    g.fillRect(x, 0, 60, c.height);
  }
  crown(g, img, 256, 430, 340, "#ff9de9", "#f79be6");
  g.font = `700 104px ${hud()}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#f79be6";
  g.shadowColor = "#ff7ce0";
  g.shadowBlur = 18;
  CHIMP_CLUB.banner.forEach((w, i) => g.fillText(w, 256, 700 + i * 122));
  g.shadowBlur = 0;
  return finish(c);
}

/** Kiosk plate: small gold crown over CHIMP CLUB on black. */
export function kioskPlate(img: HTMLImageElement) {
  const [c, g] = canvas(512, 384);
  g.fillStyle = "#0a080d";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(242,198,107,0.8)";
  g.lineWidth = 6;
  g.strokeRect(12, 12, c.width - 24, c.height - 24);
  crown(g, img, 256, 150, 190, "#ffb648", GOLD);
  goldText(g, CHIMP_CLUB.title, 256, 290, 62, SERIF, 700, 3);
  return finish(c);
}

/** Light-box poster for the back wall: gold crown over one word of the club's line (MUSIC / PEOPLE / CULTURE). */
export function tagPoster(img: HTMLImageElement, word: string) {
  const [c, g] = canvas(640, 1100);
  const bg = g.createLinearGradient(0, 0, 0, c.height);
  bg.addColorStop(0, "#1a0d22");
  bg.addColorStop(0.55, "#0c0a12");
  bg.addColorStop(1, "#2a0a26");
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(242,198,107,0.85)";
  g.lineWidth = 9;
  g.strokeRect(20, 20, c.width - 40, c.height - 40);
  g.strokeStyle = "rgba(255,79,216,0.55)";
  g.lineWidth = 4;
  g.strokeRect(44, 44, c.width - 88, c.height - 88);
  crown(g, img, 320, 330, 360, "#ffb648", GOLD);
  goldText(g, word, 320, 680, word.length > 6 ? 108 : 128, SERIF, 700, 6);
  goldText(g, "CHIMP CLUB", 320, 930, 46, hud(), 600, 10);
  return finish(c);
}
