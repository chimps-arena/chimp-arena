/**
 * Marketing Station (core-marketing-station): the LED marquee, the broadcast
 * sign, the two wall panels, the LIVE screen and the dish crown from the NFT
 * art, as canvas textures. Spelling and colours follow
 * docs/property-details/marketing-station.md; change both together.
 */
import { canvas, CYAN, crown, finish, glowText, hud, neonText, PINK } from "./neon-cantina-signs";

const GOLD = "#f2c66b";

/**
 * One repeat of the marquee: crown · CHIMP | ARENA | LIVE, on the screen's
 * dark blue-purple pixel grid. It tiles sideways, so the band can scroll.
 */
export function marqueeTile(img: HTMLImageElement) {
  const [c, g] = canvas(2048, 256);
  const bg = g.createLinearGradient(0, 0, c.width, 0);
  bg.addColorStop(0, "#1a1250");
  bg.addColorStop(0.5, "#2a1466");
  bg.addColorStop(1, "#1a1250");
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(120,140,255,0.16)";
  g.lineWidth = 1;
  for (let x = 0; x < c.width; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke(); }
  for (let y = 0; y < c.height; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
  crown(g, img, 190, 128, 250, PINK, "#ff8ff0");
  neonText(g, "CHIMP", 640, 132, 150, CYAN, hud());
  neonText(g, "ARENA", 1260, 132, 150, PINK, hud());
  neonText(g, "LIVE", 1800, 132, 150, CYAN, hud());
  g.fillStyle = "#cfe9ff";
  for (const x of [945, 1580, 2010]) g.fillRect(x, 60, 5, 136);
  const t = finish(c);
  return t;
}

/** The marquee while a shout-out is running: SHOUT-OUT | <name> | LIVE. Same size as marqueeTile, so it tiles the same way. */
export function shoutTile(img: HTMLImageElement, name: string) {
  const [c, g] = canvas(2048, 256);
  const bg = g.createLinearGradient(0, 0, c.width, 0);
  bg.addColorStop(0, "#4a0f52");
  bg.addColorStop(0.5, "#2a1466");
  bg.addColorStop(1, "#4a0f52");
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  crown(g, img, 150, 128, 210, PINK, "#ff8ff0");
  neonText(g, "SHOUT-OUT", 590, 132, 104, PINK, hud());
  const who = name.toUpperCase().slice(0, 26);
  g.font = `400 132px ${hud()}`;
  const size = Math.floor(132 * Math.min(1, 900 / g.measureText(who).width));
  neonText(g, who, 1480, 132, size, CYAN, hud());
  g.fillStyle = "#cfe9ff";
  for (const x of [965, 2000]) g.fillRect(x, 60, 5, 136);
  return finish(c);
}

/** Sign over the doors: gold crown, CHIMP ARENA, BROADCAST STATION. */
export function broadcastSign(img: HTMLImageElement) {
  const [c, g] = canvas(2048, 384);
  g.fillStyle = "#15131a";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(242,198,107,0.45)";
  g.lineWidth = 6;
  g.strokeRect(12, 12, c.width - 24, c.height - 24);
  crown(g, img, 430, 192, 330, "#ffb648", GOLD);
  glowText(g, "CHIMP ARENA", 1180, 140, 150, GOLD, hud(), 700);
  glowText(g, "BROADCAST STATION", 1180, 290, 92, "#e6b860", hud(), 600);
  return finish(c);
}

/** A tall dark wall panel of stacked words, with an optional crown heading. */
export function listPanel(img: HTMLImageElement | null, heading: string[] | null, lines: string[]) {
  const [c, g] = canvas(512, 960);
  g.fillStyle = "#17121c";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(255,79,216,0.35)";
  g.lineWidth = 5;
  g.strokeRect(10, 10, c.width - 20, c.height - 20);
  let y = 110;
  if (img && heading) {
    crown(g, img, 256, 150, 250, PINK, "#ff8ff0");
    heading.forEach((w, i) => glowText(g, w, 256, 320 + i * 82, 76, "#ff9be8", hud(), 700));
    y = 320 + heading.length * 82 + 70;
  }
  const size = Math.min(64, Math.floor(430 / (0.62 * Math.max(...lines.map((l) => l.length)))));
  const gap = Math.min(110, (c.height - y - 60) / lines.length);
  lines.forEach((l, i) => glowText(g, l, 256, y + i * gap + gap / 2, size, "#f3c6ea", hud(), 600));
  return finish(c);
}

/** The studio's centre screen: crown, CHIMP ARENA, LIVE. (The red dot beside LIVE is drawn in 3D so it can blink.) */
export function liveScreen(img: HTMLImageElement) {
  const [c, g] = canvas(640, 400);
  const bg = g.createLinearGradient(0, 0, 0, c.height);
  bg.addColorStop(0, "#1c2f8a");
  bg.addColorStop(1, "#101a4e");
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  crown(g, img, 320, 110, 210, PINK, "#ff8ff0");
  glowText(g, "CHIMP ARENA", 320, 230, 62, "#e8f1ff", hud(), 700);
  neonText(g, "LIVE", 345, 330, 96, CYAN, hud());
  return finish(c);
}

/** The pink crown on the face of the big dish, see-through background. */
export function dishCrown(img: HTMLImageElement) {
  const [c, g] = canvas(512, 384);
  crown(g, img, 256, 192, 400, PINK, "#ff8ff0");
  return finish(c);
}
