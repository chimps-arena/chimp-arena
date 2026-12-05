"use client";

/**
 * The Box (core-am12): stacked container homes, built from the property's NFT
 * art (Meshy model, which kept the crown and chimp graffiti) and finished in
 * code: container walls for the back and left side (Meshy wrapped those in the
 * banner's cloth), the CHIMP ARENA panel and banners, real neon, the clothesline
 * from the art with laundry moving in the air, a TV flickering in a room and a
 * beacon on the mast. Checklist: docs/property-details/the-box.md.
 *
 * Coordinates are metres in the building's own space (see hero-model.tsx),
 * front facing +z. Measured with /astroworld/model-preview?m=box (flat view and
 * the __mpProbe ray probe): back wall z -3.42; left wall x -4.43 (z -3.4..-0.45);
 * left tower x -4.45..-0.25 up to y 8.23; middle x -0.25..1.75 up to y 5.3;
 * right tower x 1.75..5.28 up to y 7.48, with a unit on top to y 9.75.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { HeroModel } from "./hero-model";
import { loadCrown } from "./neon-cantina-signs";
import { loftBanner, stencil } from "./loft-signs";
import { boxPanel, containerSkin, sprayCrown } from "./box-signs";
import { Banner, neon, Sign, Tube, type Seg } from "./founders-club-parts";

export const BOX_URL = "/models/env/the-box.glb";
export const SPAN = 12;

const BACK = -3.47, LEFT = -4.49;
const AMBER = neon("#ffb45a", 1.5);
const PINK = neon("#ff3fd2", 1.7);
const CYAN = neon("#3fdcff", 1.6);
const STEEL = new THREE.MeshStandardMaterial({ color: "#26222b", metalness: 0.7, roughness: 0.55 });
const WINDOW = neon("#ffc47a", 1.25);

/* ------------------------------ container walls ------------------------------ */

/** Each panel is one container face: where it sits and what colour it is. */
type Panel = { a: number; b: number; y0: number; y1: number; hex: string; doors?: boolean };
const BACK_PANELS: Panel[] = [
  { a: -4.45, b: -0.25, y0: 0, y1: 2.74, hex: "#56606e" },
  { a: -4.45, b: -0.25, y0: 2.74, y1: 5.48, hex: "#c79a1e" },
  { a: -4.45, b: -0.25, y0: 5.48, y1: 8.23, hex: "#7a4a32" },
  { a: -0.25, b: 1.75, y0: 0, y1: 2.65, hex: "#3d3a44", doors: true },
  { a: -0.25, b: 1.75, y0: 2.65, y1: 5.3, hex: "#2f6a70", doors: true },
  { a: 1.75, b: 5.28, y0: 0, y1: 2.5, hex: "#83492c" },
  { a: 1.75, b: 5.28, y0: 2.5, y1: 5.0, hex: "#8d9199" },
  { a: 1.75, b: 5.28, y0: 5.0, y1: 7.48, hex: "#3f5878" },
];
/** Container ends on the left side (a..b are z here). */
const LEFT_PANELS: Panel[] = [
  { a: -3.42, b: -0.45, y0: 0, y1: 2.74, hex: "#4a5462", doors: true },
  { a: -3.42, b: -0.45, y0: 2.74, y1: 5.48, hex: "#7d4630", doors: true },
  { a: -3.42, b: -0.45, y0: 5.48, y1: 8.23, hex: "#5a5f6b", doors: true },
];

function ContainerWalls() {
  const skins = useMemo(() => {
    const make = (list: Panel[], seed: number) =>
      list.map((p, i) => new THREE.MeshStandardMaterial({ map: containerSkin(p.hex, seed + i * 23, p.doors), roughness: 0.8, metalness: 0.3, envMapIntensity: 0.4 }));
    return { back: make(BACK_PANELS, 7), left: make(LEFT_PANELS, 101) };
  }, []);
  useEffect(() => () => [...skins.back, ...skins.left].forEach((m) => { m.map?.dispose(); m.dispose(); }), [skins]);
  return (
    <group>
      {BACK_PANELS.map((p, i) => (
        <mesh key={i} position={[(p.a + p.b) / 2, (p.y0 + p.y1) / 2, BACK]} rotation={[0, Math.PI, 0]} material={skins.back[i]}>
          <planeGeometry args={[p.b - p.a, p.y1 - p.y0]} />
        </mesh>
      ))}
      {LEFT_PANELS.map((p, i) => (
        <mesh key={i} position={[LEFT, (p.y0 + p.y1) / 2, (p.a + p.b) / 2]} rotation={[0, -Math.PI / 2, 0]} material={skins.left[i]}>
          <planeGeometry args={[p.b - p.a, p.y1 - p.y0]} />
        </mesh>
      ))}
      {/* lit windows and AC units, so the back reads as lived-in homes */}
      {[[-2.3, 6.9], [3.6, 1.45], [-1.2, 1.5]].map(([x, y], i) => (
        <group key={i} position={[x, y, BACK - 0.03]}>
          <mesh material={STEEL}>
            <boxGeometry args={[1.25, 0.95, 0.06]} />
          </mesh>
          <mesh position={[0, 0, -0.035]} rotation={[0, Math.PI, 0]} material={WINDOW}>
            <planeGeometry args={[1.05, 0.75]} />
          </mesh>
        </group>
      ))}
      {[[-3.8, 3.2], [4.5, 3.0], [0.75, 4.1]].map(([x, y], i) => (
        <mesh key={i} position={[x, y, BACK - 0.2]} material={STEEL}>
          <boxGeometry args={[0.9, 0.6, 0.4]} />
        </mesh>
      ))}
    </group>
  );
}

/* --------------------------------- neon --------------------------------- */

const B = BACK - 0.06, L = LEFT - 0.06;
const STRIPS: Seg[] = [
  // front, on surfaces measured by probe
  { a: [-3.3, 2.62, 1.95], b: [0.2, 2.62, 1.95], m: AMBER },
  { a: [1.42, 1.0, 2.32], b: [1.42, 2.3, 2.32], r: 0.03, m: CYAN },
  { a: [1.97, 5.3, 2.05], b: [1.97, 7.0, 2.05], r: 0.03, m: PINK },
  { a: [2.3, 7.12, 2.05], b: [4.4, 7.12, 2.05], r: 0.03, m: PINK },
  // back: a tube up each seam between the stacks, amber under each level
  { a: [-0.25, 0.3, B], b: [-0.25, 8.1, B], r: 0.035, m: PINK },
  { a: [1.75, 0.3, B], b: [1.75, 5.2, B], r: 0.035, m: CYAN },
  { a: [-4.3, 2.74, B], b: [-0.4, 2.74, B], m: AMBER },
  { a: [-4.3, 5.48, B], b: [-0.4, 5.48, B], m: AMBER },
  { a: [1.9, 2.5, B], b: [5.15, 2.5, B], m: AMBER },
  { a: [1.9, 5.0, B], b: [5.15, 5.0, B], m: AMBER },
  // left side
  { a: [L, 0.3, -3.3], b: [L, 8.1, -3.3], r: 0.035, m: CYAN },
  { a: [L, 2.74, -3.2], b: [L, 2.74, -0.6], m: AMBER },
  { a: [L, 5.48, -3.2], b: [L, 5.48, -0.6], m: AMBER },
];

/* ------------------------------- clothesline ------------------------------- */

/** The line strung between the two top units, as in the art, with laundry moving in the air. */
const LINE_A = new THREE.Vector3(-0.5, 9.9, -1.0), LINE_B = new THREE.Vector3(3.0, 9.6, 0.25);
const LAUNDRY: { t: number; w: number; h: number; hex: string }[] = [
  { t: 0.12, w: 0.42, h: 0.62, hex: "#1b1c24" },
  { t: 0.26, w: 0.5, h: 0.5, hex: "#2a2630" },
  { t: 0.4, w: 0.46, h: 0.7, hex: "#d9d4c8" },
  { t: 0.55, w: 0.44, h: 0.66, hex: "#a8242c" },
  { t: 0.7, w: 0.5, h: 0.56, hex: "#26355c" },
  { t: 0.85, w: 0.4, h: 0.6, hex: "#3a2a3e" },
];
function Clothesline() {
  const cloths = useRef<(THREE.Group | null)[]>([]);
  const { line, spots, yaw } = useMemo(() => {
    const at = (t: number) => {
      const p = LINE_A.clone().lerp(LINE_B, t);
      p.y -= Math.sin(t * Math.PI) * 0.35; // the line sags
      return p;
    };
    const pts: number[] = [];
    for (let i = 0; i < 16; i++) pts.push(...at(i / 16).toArray(), ...at((i + 1) / 16).toArray());
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const d = LINE_B.clone().sub(LINE_A);
    return { line: geo, spots: LAUNDRY.map((c) => at(c.t)), yaw: Math.atan2(-d.z, d.x) };
  }, []);
  useEffect(() => () => line.dispose(), [line]);
  const mats = useMemo(() => LAUNDRY.map((c) => new THREE.MeshStandardMaterial({ color: c.hex, roughness: 0.95, side: THREE.DoubleSide })), []);
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    cloths.current.forEach((g, i) => {
      // each piece swings on the line at its own pace, with a slower gust over all of them
      if (g) g.rotation.x = Math.sin(t * (1.1 + i * 0.17) + i * 1.3) * 0.16 + Math.sin(t * 0.35) * 0.1;
    });
  });
  return (
    <group>
      <lineSegments geometry={line}>
        <lineBasicMaterial color="#1a161c" />
      </lineSegments>
      {LAUNDRY.map((c, i) => (
        <group key={i} position={spots[i]} rotation={[0, yaw, 0]}>
          <group ref={(g) => { cloths.current[i] = g; }}>
            <mesh position={[0, -c.h / 2, 0]} material={mats[i]}>
              <planeGeometry args={[c.w, c.h, 1, 1]} />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}

/* ---------------------------- TV glow and beacon ---------------------------- */

const TV_COLOURS = ["#6fb6ff", "#b9d8ff", "#7a7cff", "#ffd6a8", "#58e0ff"].map((c) => new THREE.Color(c));
/** A TV flickering in the ground-floor room, and a red beacon blinking on the mast. */
function SmallLights() {
  const tv = useRef<THREE.MeshBasicMaterial>(null);
  const beacon = useRef<THREE.Mesh>(null);
  const step = useRef(-1);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const k = Math.floor(t / 0.37);
    if (k !== step.current && tv.current) {
      step.current = k;
      // programme changes shot: a new colour and brightness every third of a second or so
      tv.current.color.copy(TV_COLOURS[(k * 7) % TV_COLOURS.length]).multiplyScalar(0.45 + ((k * 13) % 5) * 0.1);
    }
    if (beacon.current) beacon.current.visible = t % 1.6 < 0.35;
  });
  return (
    <group>
      <mesh position={[-1.75, 1.55, -0.72]}>
        <planeGeometry args={[0.95, 0.55]} />
        <meshBasicMaterial ref={tv} color="#6fb6ff" toneMapped={false} />
      </mesh>
      <mesh ref={beacon} position={[3.5, 11.75, 0.87]} material={BEACON}>
        <sphereGeometry args={[0.09, 10, 8]} />
      </mesh>
    </group>
  );
}
const BEACON = neon("#ff3030", 2.4);

/* ----------------------------------- signs ----------------------------------- */

type Maps = Record<"banner" | "panel" | "spray" | "number", THREE.Texture>;
function useSigns() {
  const [maps, setMaps] = useState<Maps | null>(null);
  useEffect(() => {
    let live = true;
    let made: Maps | null = null;
    Promise.all([loadCrown(), document.fonts.ready]).then(([img]) => {
      if (!live) return;
      made = { banner: loftBanner(img), panel: boxPanel(img), spray: sprayCrown(img), number: stencil("07", "rgba(24,20,24,0.85)") };
      setMaps(made);
    });
    return () => {
      live = false;
      if (made) Object.values(made).forEach((t) => t.dispose());
    };
  }, []);
  return maps;
}

/** A matte decal on a wall (lit by the world, not glowing). */
function Decal({ at, size, ry = 0, map }: { at: [number, number, number]; size: [number, number]; ry?: number; map: THREE.Texture }) {
  return (
    <mesh position={at} rotation={[0, ry, 0]} renderOrder={2}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={map} transparent roughness={0.9} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

export function TheBox({ signs = true }: { signs?: boolean }) {
  const loaded = useSigns();
  const m = signs ? loaded : null;
  return (
    <group>
      <HeroModel url={BOX_URL} width={SPAN} span="max" tone={0.85} />
      <ContainerWalls />
      {STRIPS.map((s, i) => <Tube key={i} {...s} />)}
      <Clothesline />
      <SmallLights />
      {m && (
        <>
          {/* front: the dark CHIMP ARENA panel, lower right */}
          <Sign at={[4.15, 3.82, 2.2]} size={[2.0, 2.0]} map={m.panel} glow={1.1} />
          {/* left side: the tall banner from the art */}
          <Banner at={[L - 0.02, 6.85, -1.95]} size={[1.5, 2.4]} ry={-Math.PI / 2} map={m.banner} />
          {/* back: spray crown on the yellow container, the unit number, a banner */}
          <Decal at={[-2.35, 4.15, B]} size={[2.2, 1.72]} ry={Math.PI} map={m.spray} />
          <Decal at={[3.5, 3.75, B]} size={[1.9, 0.95]} ry={Math.PI} map={m.number} />
          <Banner at={[3.5, 6.2, B - 0.02]} size={[1.1, 2.0]} ry={Math.PI} map={m.banner} />
        </>
      )}
      {/* Two real lights only: the ground-floor room and the top-left room. */}
      <pointLight position={[-1.4, 1.7, 0.8]} color="#ffb060" intensity={16} distance={5} decay={2} />
      <pointLight position={[-2.2, 6.9, 0.4]} color="#ffb060" intensity={18} distance={6} decay={2} />
    </group>
  );
}
