/**
 * Loft L09 (core-l09): banners, the terrace panel, the hung rug, the door
 * stencil and the poster from the NFT art, as canvas textures. Spelling and
 * colours follow docs/property-details/loft-l09.md; change both together.
 */
import { canvas, crown, finish, hud } from "./neon-cantina-signs";

/** Deep purple cloth banner: pale violet crown over CHIMP ARENA. */
export function loftBanner(img: HTMLImageElement) {
  const [c, g] = canvas(512, 1280);
  const cloth = g.createLinearGradient(0, 0, c.width, c.height);
  cloth.addColorStop(0, "#3d1a5c");
  cloth.addColorStop(1, "#2a1042");
  g.fillStyle = cloth;
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 6; i++) {
    const x = 30 + i * 88;
    const fold = g.createLinearGradient(x, 0, x + 64, 0);
    fold.addColorStop(0, "rgba(0,0,0,0)");
    fold.addColorStop(0.5, "rgba(0,0,0,0.18)");
    fold.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = fold;
    g.fillRect(x, 0, 64, c.height);
  }
  crown(g, img, 256, 470, 380, "#d9a8ff", "#d7a6f5");
  g.font = `700 108px ${hud()}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#d7a6f5";
  ["CHIMP", "ARENA"].forEach((w, i) => g.fillText(w, 256, 770 + i * 126));
  return finish(c);
}

/** Black terrace rail panel: pale gold crown over CHIMP ARENA. */
export function railPanel(img: HTMLImageElement) {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#0d0b10";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(180,160,130,0.5)";
  g.lineWidth = 8;
  g.strokeRect(10, 10, c.width - 20, c.height - 20);
  crown(g, img, 256, 185, 230, "transparent", "#d9c39a");
  g.font = `700 70px ${hud()}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#d9c39a";
  ["CHIMP", "ARENA"].forEach((w, i) => g.fillText(w, 256, 340 + i * 80));
  return finish(c);
}

/** The red patterned rug hung over the terrace rail. */
export function hungRug() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#6e1420";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "#c98a3a";
  g.lineWidth = 10;
  g.strokeRect(24, 24, c.width - 48, c.height - 48);
  g.strokeStyle = "#3a0a14";
  g.lineWidth = 6;
  g.strokeRect(48, 48, c.width - 96, c.height - 96);
  // nested diamonds, like a woven medallion
  for (const [s, col] of [[190, "#c98a3a"], [150, "#8a1c2a"], [110, "#e0b060"], [64, "#3a0a14"]] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(256, 256 - s);
    g.lineTo(256 + s * 0.8, 256);
    g.lineTo(256, 256 + s);
    g.lineTo(256 - s * 0.8, 256);
    g.closePath();
    g.fill();
  }
  for (const [x, y] of [[100, 100], [412, 100], [100, 412], [412, 412]]) {
    g.fillStyle = "#e0b060";
    g.beginPath();
    g.arc(x, y, 22, 0, Math.PI * 2);
    g.fill();
  }
  return finish(c);
}

/** Stencilled unit number on worn steel, see-through background. */
export function stencil(text: string, paint = "rgba(22,18,20,0.88)") {
  const [c, g] = canvas(512, 256);
  g.font = `700 190px 'Courier New', ui-monospace, monospace`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = paint;
  g.fillText(text, 256, 132);
  // worn: knock a few scratches out of the paint
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 9; i++) g.fillRect(40 + i * 52, 40 + ((i * 37) % 150), 34, 5);
  return finish(c);
}

/** Poster seen through the door: gold crown on black in a thin frame. */
export function crownPoster(img: HTMLImageElement) {
  const [c, g] = canvas(384, 512);
  g.fillStyle = "#0b090c";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "#b98a3c";
  g.lineWidth = 8;
  g.strokeRect(14, 14, c.width - 28, c.height - 28);
  crown(g, img, 192, 230, 260, "#ffb648", "#e6b055");
  return finish(c);
}
