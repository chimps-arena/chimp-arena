/**
 * The Box (core-am12): container wall skins for the sides Meshy left blank,
 * plus its panel sign and spray-paint crown, as canvas textures. Marks and
 * colours follow docs/property-details/the-box.md; change both together.
 */
import { canvas, crown, finish, hud } from "./neon-cantina-signs";

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/**
 * One face of a worn shipping container: corrugated ribs, a steel frame, rust
 * running down from the top rail and scuffs. `doors` draws the end with its
 * two doors and lock bars.
 */
export function containerSkin(hex: string, seed: number, doors = false) {
  const [c, g] = canvas(doors ? 512 : 1024, 512);
  const r = rng(seed);
  g.fillStyle = hex;
  g.fillRect(0, 0, c.width, c.height);
  // corrugation: a light and a dark edge on every rib
  for (let x = 0; x < c.width; x += 26) {
    const rib = g.createLinearGradient(x, 0, x + 26, 0);
    rib.addColorStop(0, "rgba(255,255,255,0.10)");
    rib.addColorStop(0.45, "rgba(0,0,0,0)");
    rib.addColorStop(0.55, "rgba(0,0,0,0.22)");
    rib.addColorStop(1, "rgba(0,0,0,0.05)");
    g.fillStyle = rib;
    g.fillRect(x, 0, 26, c.height);
  }
  // rust streaks from the top rail, grime rising from the bottom
  for (let i = 0; i < 46; i++) {
    const x = r() * c.width, len = 40 + r() * 260, w = 3 + r() * 14;
    const streak = g.createLinearGradient(0, 30, 0, 30 + len);
    streak.addColorStop(0, `rgba(96,44,18,${0.25 + r() * 0.4})`);
    streak.addColorStop(1, "rgba(96,44,18,0)");
    g.fillStyle = streak;
    g.fillRect(x, 30, w, len);
  }
  const grime = g.createLinearGradient(0, c.height - 150, 0, c.height);
  grime.addColorStop(0, "rgba(10,8,12,0)");
  grime.addColorStop(1, "rgba(10,8,12,0.6)");
  g.fillStyle = grime;
  g.fillRect(0, c.height - 150, c.width, 150);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "20,16,22" : "150,120,90"},${0.15 + r() * 0.3})`;
    const s = 2 + r() * 7;
    g.fillRect(r() * c.width, r() * c.height, s, s * (0.4 + r()));
  }
  if (doors) {
    g.strokeStyle = "rgba(12,10,14,0.85)";
    g.lineWidth = 6;
    g.strokeRect(34, 34, c.width / 2 - 38, c.height - 68);
    g.strokeRect(c.width / 2 + 4, 34, c.width / 2 - 38, c.height - 68);
    g.fillStyle = "rgba(170,165,175,0.85)";
    for (const x of [130, 200, 312, 382]) g.fillRect(x, 40, 9, c.height - 80);
    g.fillStyle = "rgba(20,18,22,0.9)";
    for (const x of [130, 200, 312, 382]) g.fillRect(x - 8, c.height / 2 - 12, 25, 24);
  }
  // steel frame
  g.fillStyle = "rgba(14,12,16,0.9)";
  g.fillRect(0, 0, c.width, 26);
  g.fillRect(0, c.height - 26, c.width, 26);
  g.fillRect(0, 0, 24, c.height);
  g.fillRect(c.width - 24, 0, 24, c.height);
  return finish(c);
}

/** The crown as black spray paint with soft overspray and a drip, see-through background. */
export function sprayCrown(img: HTMLImageElement) {
  const [c, g] = canvas(512, 400);
  g.filter = "blur(7px)";
  crown(g, img, 256, 180, 400, "transparent", "rgba(10,8,10,0.45)");
  g.filter = "blur(1.2px)";
  crown(g, img, 256, 180, 380, "transparent", "#0e0b0d");
  g.filter = "none";
  g.fillStyle = "#0e0b0d";
  for (const [x, len] of [[168, 70], [300, 110], [352, 48]]) g.fillRect(x, 290, 5, len);
  return finish(c);
}

/** Dark steel panel on the front: pale violet crown over CHIMP ARENA. */
export function boxPanel(img: HTMLImageElement) {
  const [c, g] = canvas(768, 768);
  const bg = g.createLinearGradient(0, 0, 0, c.height);
  bg.addColorStop(0, "#15121c");
  bg.addColorStop(1, "#0d0b12");
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  crown(g, img, 384, 300, 330, "#c9a0ff", "#cbb2f2");
  g.font = `700 104px ${hud()}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#cbb2f2";
  g.shadowColor = "#b78cff";
  g.shadowBlur = 16;
  ["CHIMP", "ARENA"].forEach((w, i) => g.fillText(w, 384, 530 + i * 118));
  g.shadowBlur = 0;
  return finish(c);
}
