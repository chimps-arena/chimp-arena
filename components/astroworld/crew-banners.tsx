"use client";

/**
 * The reigning crew's banners, hung on the inside of the Arena wall.
 *
 * The crew that won last week's crew race flies its colours here for the week
 * (founders' rule; see shared/src/crews.ts). No reigning crew, no banners.
 *
 * Twelve banners, one picture, one draw call: the banner is painted once on a
 * small canvas (the crew's colour, its tag, its name) and drawn as instances
 * of one flat shape. They are real cloth on the wall, not floating labels, so
 * fighters and cover stand in front of them.
 *
 * Must be mounted inside the group that sits at the Arena's centre.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ARENA, ARENA_SEGMENTS, ARENA_WALL_HEIGHT, arenaGate, type CrewWeekEntry } from "@chimp-arena/shared";
import { useReigningCrew } from "./crew-week";

const BANNER_W = 2.6;
const BANNER_H = 5.2;
/** Top edge: just under the gold trim that runs along the wall. */
const BANNER_TOP = ARENA_WALL_HEIGHT - 0.55;
/** How far in front of the wall's inner face (the trim sits at 0.62). */
const BANNER_OFF = 0.66;
const FONT = '"Arial Black", "Segoe UI", system-ui, sans-serif';
const GOLD = "#f5b301";

/** Dark lettering on light crew colours (banana yellow, green), white on the rest. */
function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum > 140 ? "#140f00" : "#ffffff";
}

/** A swallow-tailed banner: gold edge, the crew's colour, tag large, name beneath. */
function paintBanner(crew: Pick<CrewWeekEntry, "name" | "tag" | "color">): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const shape = (inset: number) => {
    g.beginPath();
    g.moveTo(inset, inset);
    g.lineTo(W - inset, inset);
    g.lineTo(W - inset, H - inset * 1.6);
    g.lineTo(W / 2, H - 78 - inset * 0.4);
    g.lineTo(inset, H - inset * 1.6);
    g.closePath();
  };
  shape(0);
  g.fillStyle = GOLD;
  g.fill();
  shape(10);
  g.fillStyle = crew.color;
  g.fill();
  // the cloth darkens toward the tails, so it does not read as a flat sticker
  g.save();
  shape(10);
  g.clip();
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.38)");
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
  g.restore();

  const ink = inkOn(crew.color);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = ink;
  g.globalAlpha = 0.85;
  g.font = `700 19px ${FONT}`;
  g.fillText("REIGNING CREW", W / 2, 44, W - 48);
  g.globalAlpha = 1;
  g.fillRect(48, 64, W - 96, 3);
  g.font = `900 132px ${FONT}`;
  g.fillText(crew.tag, W / 2, 180, W - 44);
  g.font = `900 30px ${FONT}`;
  // the name on one line if it fits, else one word a line
  const words = crew.name.toUpperCase().split(" ");
  const lines = g.measureText(words.join(" ")).width <= W - 52 ? [words.join(" ")] : words;
  lines.slice(0, 3).forEach((line, i) => g.fillText(line, W / 2, 290 + i * 36, W - 52));

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Where the banners hang: every second stretch of wall, never a gate. */
function bannerMatrices(): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  const r = ARENA.radius - BANNER_OFF;
  const y = BANNER_TOP - BANNER_H / 2;
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < ARENA_SEGMENTS; i++) {
    if (arenaGate(i) || i % 2 === 1) continue;
    const a = (i / ARENA_SEGMENTS) * Math.PI * 2;
    // a flat shape faces +z; turned by a + half a turn it faces the middle of the ring
    q.setFromAxisAngle(up, a + Math.PI);
    out.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r), q, one));
  }
  return out;
}

const MATRICES = bannerMatrices();
const SHAPE = new THREE.PlaneGeometry(BANNER_W, BANNER_H);

function Banners({ crew }: { crew: CrewWeekEntry }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const { name, tag, color } = crew;
  const material = useMemo(() => {
    // alphaTest cuts the swallow tail out of the square without the cost (and sorting trouble) of blending
    return new THREE.MeshBasicMaterial({ map: paintBanner({ name, tag, color }), alphaTest: 0.5, toneMapped: false });
  }, [name, tag, color]);
  useEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    MATRICES.forEach((mat, i) => m.setMatrixAt(i, mat));
    m.instanceMatrix.needsUpdate = true;
    // the ring is 88 m across: without this the whole set is culled by the first banner's own bounds
    m.computeBoundingSphere();
  }, []);
  return <instancedMesh ref={mesh} args={[SHAPE, material, MATRICES.length]} material={material} />;
}

export function ReigningBanners() {
  const crew = useReigningCrew();
  return crew ? <Banners crew={crew} /> : null;
}
