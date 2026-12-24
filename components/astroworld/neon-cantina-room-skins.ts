/**
 * Painted surfaces of the Neon Cantina's Story Room (neon-cantina-room.tsx).
 * The room has no lamps of its own (every real light costs the whole world), so
 * its light is painted in: warm pools under the pendants, pink from the neon.
 */
import * as THREE from "three";
import { CHARACTERS } from "@chimp-arena/shared";
import { canvas, crown, CYAN, finish, glowText, hud, neonText, PINK } from "./neon-cantina-signs";

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** A soft pool of light. */
function pool(g: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number) {
  const p = g.createRadialGradient(x, y, 0, x, y, r);
  p.addColorStop(0, `rgba(${rgb},${a})`);
  p.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = p;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Plum plaster over a dark timber wainscot with a brass rail. No vertical detail, so it can stretch to any wall length. */
function plaster(g: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  const r = seeded(seed);
  const v = g.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, "#1c0f26");
  v.addColorStop(0.62, "#2c1436");
  v.addColorStop(0.66, "#150c12");
  v.addColorStop(1, "#0d080c");
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
  // worn patches in the plaster
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "255,120,220" : "20,8,30"},${0.02 + r() * 0.03})`;
    g.fillRect(r() * w, r() * h * 0.62, 40 + r() * 260, 6 + r() * 30);
  }
  // wainscot boards (horizontal) and the rail
  for (let y = h * 0.68; y < h; y += h * 0.08) {
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(0, y, w, 2);
  }
  g.fillStyle = "#8a6a2c";
  g.fillRect(0, h * 0.635, w, h * 0.012);
  g.fillStyle = "rgba(255,214,140,0.5)";
  g.fillRect(0, h * 0.635, w, 2);
}

/** Side and end walls. */
export function roomWall(seed = 3) {
  const [c, g] = canvas(1024, 512);
  plaster(g, c.width, c.height, seed);
  g.globalCompositeOperation = "lighter";
  pool(g, c.width * 0.5, c.height * 0.2, c.width * 0.55, "255,150,90", 0.16);
  return finish(c);
}

const CREW = { cols: 16, rows: 3 };
const LABEL_COLS = 8;

/**
 * The crew wall: every Astrochimpz character framed on the wall behind the bar,
 * in roster order. `labels` is the bottle-label sheet (one cell per character:
 * art, name and tier), so the faces here match the bottles next door.
 * Drawn for a wall 10.4 m x 3.25 m.
 */
export function crewWall(labels: HTMLImageElement) {
  const [c, g] = canvas(4096, 1280);
  const W = c.width, H = c.height;
  plaster(g, W, H, 17);
  const cellW = labels.width / LABEL_COLS;
  const cellH = labels.height / Math.ceil(CHARACTERS.length / LABEL_COLS);
  // frames: 16 x 3 over the plaster, above the rail
  const fw = 168, fh = 224, gapX = 232, gapY = 252;
  const x0 = (W - gapX * (CREW.cols - 1)) / 2, y0 = 150;
  CHARACTERS.forEach((_, i) => {
    const col = i % CREW.cols, row = Math.floor(i / CREW.cols);
    const cx = x0 + col * gapX, cy = y0 + row * gapY;
    g.fillStyle = "rgba(0,0,0,0.55)"; // shadow
    g.fillRect(cx - fw / 2 + 8, cy - fh / 2 + 10, fw, fh);
    g.fillStyle = i % 3 === 0 ? "#7d6128" : "#2a2230"; // brass or dark frame
    g.fillRect(cx - fw / 2 - 10, cy - fh / 2 - 10, fw + 20, fh + 20);
    g.drawImage(labels, (i % LABEL_COLS) * cellW, Math.floor(i / LABEL_COLS) * cellH, cellW, cellH, cx - fw / 2, cy - fh / 2, fw, fh);
    g.strokeStyle = "rgba(255,230,180,0.25)";
    g.lineWidth = 2;
    g.strokeRect(cx - fw / 2 - 9, cy - fh / 2 - 9, fw + 18, fh + 18);
  });
  // The last place on the wall is left for the next one.
  {
    const i = CHARACTERS.length;
    const cx = x0 + (i % CREW.cols) * gapX, cy = y0 + Math.floor(i / CREW.cols) * gapY;
    g.strokeStyle = "rgba(255,79,216,0.7)";
    g.lineWidth = 4;
    g.setLineDash([14, 10]);
    g.strokeRect(cx - fw / 2 - 8, cy - fh / 2 - 8, fw + 16, fh + 16);
    g.setLineDash([]);
    glowText(g, "YOU?", cx, cy, 44, PINK, hud());
  }
  // picture lights along the top, pink wash at the ends
  g.globalCompositeOperation = "lighter";
  for (let col = 0; col < CREW.cols; col += 2) pool(g, x0 + (col + 0.5) * gapX, 40, 420, "255,190,120", 0.2);
  pool(g, 0, H * 0.5, 700, "255,60,210", 0.22);
  pool(g, W, H * 0.5, 700, "70,220,255", 0.16);
  g.globalCompositeOperation = "source-over";
  // darken toward the floor
  const fall = g.createLinearGradient(0, H * 0.6, 0, H);
  fall.addColorStop(0, "rgba(0,0,0,0)");
  fall.addColorStop(1, "rgba(0,0,0,0.45)");
  g.fillStyle = fall;
  g.fillRect(0, H * 0.6, W, H * 0.4);
  return finish(c);
}

/** Brass plate under the crew wall. */
export function crewPlate() {
  const [c, g] = canvas(1024, 96);
  g.fillStyle = "#6f5524";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(255,230,170,0.6)";
  g.lineWidth = 4;
  g.strokeRect(4, 4, c.width - 8, c.height - 8);
  g.fillStyle = "#1a1208";
  g.font = `600 44px ${hud()}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("THE CREW WALL  ·  ALL CREWS WELCOME", c.width / 2, c.height / 2 + 2);
  return finish(c);
}

/** Dark boards with the light the room puts on them. Drawn for a floor 10.4 m x 4.1 m; canvas top = the windows. */
export function roomFloor() {
  const [c, g] = canvas(2048, 808);
  const r = seeded(23);
  g.fillStyle = "#0d0a0d";
  g.fillRect(0, 0, c.width, c.height);
  const board = 58;
  for (let y = 0; y < c.height; y += board) {
    let x = -r() * 300;
    while (x < c.width) {
      const len = 260 + r() * 340;
      const v = 34 + Math.floor(r() * 16);
      g.fillStyle = `rgb(${v + 8},${v},${v - 2})`;
      g.fillRect(x + 1, y + 1, len - 2, board - 2);
      x += len;
    }
  }
  g.globalCompositeOperation = "lighter";
  for (const x of [0.19, 0.5, 0.81]) pool(g, c.width * x, c.height * 0.2, 330, "255,170,90", 0.34); // pendants over the booths
  for (const x of [0.19, 0.5, 0.81]) pool(g, c.width * x, 0, 420, "255,60,210", 0.2); // window neon
  pool(g, c.width * 0.95, c.height * 0.7, 300, "80,220,255", 0.3); // jukebox
  pool(g, c.width * 0.03, c.height * 0.62, 300, "255,60,210", 0.3); // door
  return finish(c);
}

/** Dark ceiling with beams. */
export function roomCeiling() {
  const [c, g] = canvas(1024, 404);
  g.fillStyle = "#0b070d";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#17111a";
  for (let x = 40; x < c.width; x += 128) g.fillRect(x, 0, 22, c.height);
  g.fillStyle = "#211826";
  g.fillRect(0, c.height * 0.48, c.width, 14); // a pipe run
  g.globalCompositeOperation = "lighter";
  for (const x of [0.19, 0.5, 0.81]) pool(g, c.width * x, c.height * 0.2, 150, "255,170,90", 0.25);
  return finish(c);
}

/** Ribbed dark metal for the outside of the back room. */
export function ribbedMetal() {
  const [c, g] = canvas(512, 256);
  const r = seeded(41);
  g.fillStyle = "#17131c";
  g.fillRect(0, 0, c.width, c.height);
  for (let x = 0; x < c.width; x += 16) {
    const v = g.createLinearGradient(x, 0, x + 16, 0);
    v.addColorStop(0, "rgba(255,255,255,0.07)");
    v.addColorStop(0.5, "rgba(0,0,0,0.35)");
    v.addColorStop(1, "rgba(255,255,255,0.03)");
    g.fillStyle = v;
    g.fillRect(x, 0, 16, c.height);
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "120,70,40" : "0,0,0"},${0.05 + r() * 0.1})`;
    g.fillRect(r() * c.width, r() * c.height, 4 + r() * 10, 20 + r() * 90);
  }
  const t = finish(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Neon lettering on a clear background: one or two lines. */
export function neonLines(lines: string[], colors: string[], w = 2048, h = 512) {
  const [c, g] = canvas(w, h);
  const size = (h / lines.length) * 0.62;
  lines.forEach((text, i) => neonText(g, text, w / 2, (h / lines.length) * (i + 0.5), size, colors[i % colors.length], hud()));
  return finish(c);
}

/** The sign that points to the door: crown, STORY ROOM and an arrow. `arrow` = which way it points. */
export function storyRoomSign(img: HTMLImageElement, arrow: "left" | "right" | "none") {
  const [c, g] = canvas(1024, 256);
  g.fillStyle = "#0e0a12";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(160,150,175,0.4)";
  g.lineWidth = 6;
  g.strokeRect(3, 3, c.width - 6, c.height - 6);
  crown(g, img, arrow === "none" ? 120 : arrow === "left" ? 300 : 120, 128, 130, PINK, "#ff8ff0");
  const tx = arrow === "none" ? 590 : arrow === "left" ? 690 : 500;
  neonText(g, "STORY ROOM", tx, 132, 100, CYAN, hud());
  if (arrow !== "none") {
    const ax = arrow === "left" ? 110 : c.width - 110, d = arrow === "left" ? -1 : 1;
    g.strokeStyle = PINK;
    g.shadowColor = PINK;
    g.shadowBlur = 30;
    g.lineWidth = 14;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(ax - d * 60, 128);
    g.lineTo(ax + d * 60, 128);
    g.moveTo(ax + d * 20, 84);
    g.lineTo(ax + d * 60, 128);
    g.lineTo(ax + d * 20, 172);
    g.stroke();
    g.shadowBlur = 0;
  }
  return finish(c);
}

/** Front of the jukebox: speaker grille, a lit title window, selector keys. */
export function jukeboxFace() {
  const [c, g] = canvas(512, 768);
  g.fillStyle = "#1a0f1e";
  g.fillRect(0, 0, c.width, c.height);
  // title window
  const win = g.createLinearGradient(0, 110, 0, 300);
  win.addColorStop(0, "#ffd9a0");
  win.addColorStop(1, "#ff9a4a");
  g.fillStyle = win;
  g.fillRect(70, 120, 372, 170);
  g.fillStyle = "#2a1408";
  g.font = `600 30px ${hud()}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  ["ORBITAL DRIFT", "GOOD CREWS", "BETTER STORIES"].forEach((t, i) => g.fillText(t, 256, 160 + i * 46));
  // keys
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? "#ff4fd8" : "#4fe3ff";
    g.fillRect(84 + i * 44, 320, 30, 22);
  }
  // grille
  g.fillStyle = "#0a060c";
  g.fillRect(70, 380, 372, 330);
  g.strokeStyle = "rgba(200,170,110,0.55)";
  g.lineWidth = 5;
  for (let x = 90; x < 440; x += 22) {
    g.beginPath();
    g.moveTo(x, 386);
    g.lineTo(x, 704);
    g.stroke();
  }
  return finish(c);
}
