"use client";

/**
 * Loft L09 (core-l09): a home on a raised deck, built from the property's NFT
 * art (Meshy model) and finished in code: banners, door number, neon strips,
 * the festoon lights along the railings, stairs up to the deck, a pendant lamp
 * in the window, a dressed back wall and a cat on the terrace.
 * Checklist: docs/property-details/loft-l09.md.
 *
 * Coordinates are metres in the building's own space (see hero-model.tsx),
 * front facing +z. Measured with /astroworld/model-preview?m=loft (flat view
 * and the __mpProbe ray probe): deck top y 3.28 with its front edge at z 2.65;
 * door wall z 0.0 (door x -3.2..-2.3); window wall z 1.57 (window x -1.3..2.3,
 * y 4.4..6.4); terrace x 2.5..5.5; back wall z -2.63; rail top y 4.15.
 */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { HeroModel } from "./hero-model";
import { Pet } from "./env-models";
import { loadCrown } from "./neon-cantina-signs";
import { crownPoster, hungRug, loftBanner, railPanel, stencil } from "./loft-signs";
import { Banner, neon, Sign, Tube, type Seg } from "./founders-club-parts";

export const LOFT_URL = "/models/env/loft-l09.glb";
export const WIDTH = 12;

const DECK = 3.28, DECK_Z = 2.65, RAIL = 4.15, BACK_Z = -2.63;

const AMBER = neon("#ffb45a", 1.5);
const PINK = neon("#ff3fd2", 1.7);
const CYAN = neon("#3fdcff", 1.6);
const STEEL = new THREE.MeshStandardMaterial({ color: "#2a2630", metalness: 0.75, roughness: 0.5 });
const GRATE = new THREE.MeshStandardMaterial({ color: "#3a3540", metalness: 0.6, roughness: 0.6 });

/* -------------------------------- neon strips -------------------------------- */

const STRIPS: Seg[] = [
  { a: [-2.24, 3.4, 0.06], b: [-2.24, 6.0, 0.06], m: AMBER }, // door jamb
  { a: [-3.4, 6.72, 1.72], b: [-2.3, 6.72, 1.72], r: 0.035, m: CYAN }, // under the door canopy
  { a: [-4.0, 6.9, 1.76], b: [-3.5, 6.9, 1.76], r: 0.03, m: PINK },
  { a: [0, 3.95, 1.86], b: [1.8, 3.95, 1.86], r: 0.03, m: PINK }, // under the window
  { a: [-5.5, 3.14, DECK_Z + 0.03], b: [-3.0, 3.14, DECK_Z + 0.03], r: 0.02, m: CYAN }, // deck edge
  { a: [2.6, 3.14, DECK_Z + 0.03], b: [5.4, 3.14, DECK_Z + 0.03], r: 0.02, m: CYAN },
  // back wall: two warm strips and a cyan line at deck level
  { a: [-4.6, 3.5, BACK_Z - 0.05], b: [-4.6, 6.9, BACK_Z - 0.05], m: AMBER },
  { a: [1.6, 3.5, BACK_Z - 0.05], b: [1.6, 6.9, BACK_Z - 0.05], m: AMBER },
  { a: [-5.0, 3.14, BACK_Z - 0.05], b: [2.0, 3.14, BACK_Z - 0.05], r: 0.02, m: CYAN },
];

/* ----------------------------------- stairs ----------------------------------- */

/** Open steel stairs from the ground to the gap in the front rail (x 0.05..1.55). */
const STEPS = 16, RISE = DECK / STEPS, TREAD = 0.27;
const STAIR_X: [number, number] = [0.05, 1.55];
const RUN = TREAD * STEPS;
function Stairs() {
  const slope = Math.atan2(DECK, RUN), len = Math.hypot(DECK, RUN);
  const cx = (STAIR_X[0] + STAIR_X[1]) / 2, w = STAIR_X[1] - STAIR_X[0];
  return (
    <group>
      {Array.from({ length: STEPS - 1 }, (_, i) => (
        <mesh key={i} position={[cx, DECK - (i + 1) * RISE, DECK_Z + TREAD * i + TREAD / 2]} material={GRATE}>
          <boxGeometry args={[w, 0.04, TREAD - 0.02]} />
        </mesh>
      ))}
      {STAIR_X.map((x) => (
        <group key={x}>
          {/* stringer under the treads, handrail above them */}
          <mesh position={[x, DECK / 2 - 0.1, DECK_Z + RUN / 2]} rotation={[slope, 0, 0]} material={STEEL}>
            <boxGeometry args={[0.06, 0.2, len]} />
          </mesh>
          <mesh position={[x, DECK / 2 + 0.9, DECK_Z + RUN / 2]} rotation={[slope, 0, 0]} material={STEEL}>
            <boxGeometry args={[0.05, 0.05, len]} />
          </mesh>
          {[0, 0.33, 0.66, 1].map((t) => (
            <mesh key={t} position={[x, DECK * (1 - t) + 0.45, DECK_Z + RUN * t]} material={STEEL}>
              <boxGeometry args={[0.04, 0.9, 0.04]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/* ------------------------------- festoon lights ------------------------------- */

/** Runs of string lights: each list is the anchor points of one string. */
const HANG = RAIL - 0.08;
const STRINGS: [number, number, number][][] = [
  [-5.6, -4.7, -3.8, -2.9].map((x) => [x, HANG, DECK_Z]),
  [2.5, 3.5, 4.5, 5.5].map((x) => [x, HANG, DECK_Z]),
  [2.64, 1.5, 0.35, -0.8].map((z) => [-5.68, HANG, z]),
  ...STAIR_X.map((x) => [0, 0.25, 0.5, 0.75, 1].map((t): [number, number, number] => [x, DECK * (1 - t) + 0.86, DECK_Z + RUN * t])),
];
/** Mostly warm white, with pink, cyan and green mixed in, as in the art. */
const BULB_COLOURS = ["#ffd9a0", "#ff5fd6", "#4fe0ff", "#6dff9a"];
const PATTERN = [0, 0, 1, 0, 2, 0, 0, 3];

function Festoon() {
  const built = useMemo(() => {
    const spots: THREE.Vector3[] = [];
    const wire: number[] = [];
    for (const anchors of STRINGS) {
      for (let s = 0; s < anchors.length - 1; s++) {
        const a = new THREE.Vector3(...anchors[s]), b = new THREE.Vector3(...anchors[s + 1]);
        const n = Math.max(3, Math.round(a.distanceTo(b) / 0.28));
        let prev = a;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const p = a.clone().lerp(b, t);
          p.y -= Math.sin(t * Math.PI) * 0.13; // the string sags between posts
          wire.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
          if (i < n) spots.push(p.clone().setY(p.y - 0.05));
          prev = p;
        }
      }
    }
    const geo = new THREE.SphereGeometry(0.045, 8, 6);
    const mat = new THREE.Matrix4();
    const groups = BULB_COLOURS.map((hex, k) => {
      const mine = spots.filter((_, i) => PATTERN[i % PATTERN.length] === k);
      const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: hex, toneMapped: false }), mine.length);
      mine.forEach((p, i) => m.setMatrixAt(i, mat.makeTranslation(p.x, p.y, p.z)));
      return m;
    });
    const wires = new THREE.BufferGeometry();
    wires.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
    return { groups, wires, geo, base: BULB_COLOURS.map((h) => new THREE.Color(h)) };
  }, []);
  useEffect(() => () => {
    built.geo.dispose();
    built.wires.dispose();
    built.groups.forEach((m) => { (m.material as THREE.Material).dispose(); m.dispose(); });
  }, [built]);
  const live = useRef<typeof built | null>(null);
  useEffect(() => { live.current = built; }, [built]);
  // Each colour breathes at its own pace, so the strings twinkle instead of pulsing together.
  useFrame(({ clock }) => {
    const b = live.current;
    if (!b) return;
    b.groups.forEach((m, k) => {
      (m.material as THREE.MeshBasicMaterial).color.copy(b.base[k]).multiplyScalar(1.45 + 0.4 * Math.sin(clock.elapsedTime * (0.9 + k * 0.37) + k * 1.9));
    });
  });
  return (
    <group>
      {built.groups.map((m, i) => <primitive key={i} object={m} />)}
      <lineSegments geometry={built.wires}>
        <lineBasicMaterial color="#17131a" />
      </lineSegments>
    </group>
  );
}

/* ------------------------------- pendant lamp ------------------------------- */

const GLOBE = neon("#ffc27a", 1.9);
/** The globe lamp seen in the window, swaying a little. */
function Pendant() {
  const arm = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (arm.current) arm.current.rotation.z = Math.sin(clock.elapsedTime * 0.8) * 0.05;
  });
  return (
    <group ref={arm} position={[1.25, 6.95, 0.5]}>
      <mesh position={[0, -0.55, 0]} material={STEEL}>
        <cylinderGeometry args={[0.008, 0.008, 1.1, 5]} />
      </mesh>
      <mesh position={[0, -1.22, 0]} material={GLOBE}>
        <sphereGeometry args={[0.17, 16, 12]} />
      </mesh>
    </group>
  );
}

/* ----------------------------------- signs ----------------------------------- */

type Maps = Record<"banner" | "panel" | "rug" | "number" | "numberPale" | "poster", THREE.Texture>;
function useSigns() {
  const [maps, setMaps] = useState<Maps | null>(null);
  useEffect(() => {
    let live = true;
    let made: Maps | null = null;
    Promise.all([loadCrown(), document.fonts.ready]).then(([img]) => {
      if (!live) return;
      made = { banner: loftBanner(img), panel: railPanel(img), rug: hungRug(), number: stencil("L09"), numberPale: stencil("L09", "rgba(214,206,222,0.9)"), poster: crownPoster(img) };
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

export function LoftL09({ signs = true }: { signs?: boolean }) {
  const loaded = useSigns();
  const m = signs ? loaded : null;
  return (
    <group>
      <HeroModel url={LOFT_URL} width={WIDTH} tone={0.8} />
      {STRIPS.map((s, i) => <Tube key={i} {...s} />)}
      <Stairs />
      <Festoon />
      <Pendant />
      {/* cyan keypad by the door */}
      <mesh position={[-1.98, 4.7, 0.04]} material={CYAN}>
        <boxGeometry args={[0.16, 0.3, 0.03]} />
      </mesh>
      {/* the resident cat, pacing the terrace */}
      <group position={[4.0, DECK, 0.4]}>
        <Suspense fallback={null}>
          <Pet id="astrokitty" size={0.5} radius={0.9} speed={0.28} />
        </Suspense>
      </group>
      {m && (
        <>
          <Banner at={[-4.62, 5.9, 0.27]} size={[0.8, 2.0]} ry={0} map={m.banner} />
          {/* the art stencils the number by the door (it reads "07" there; the property is L09) */}
          <Decal at={[-1.86, 5.45, 0.05]} size={[0.6, 0.3]} map={m.number} />
          <Sign at={[-2.75, 5.0, -2.42]} size={[0.75, 1.0]} map={m.poster} glow={1.05} />
          <Decal at={[3.05, 3.74, DECK_Z + 0.02]} size={[0.8, 0.8]} map={m.panel} />
          <Decal at={[4.05, 3.74, DECK_Z + 0.03]} size={[0.8, 0.8]} map={m.rug} />
          {/* back wall: the unit number large, and a banner */}
          <Decal at={[-1.5, 5.3, BACK_Z - 0.03]} size={[3.2, 1.6]} ry={Math.PI} map={m.numberPale} />
          <Banner at={[0.9, 5.2, BACK_Z - 0.04]} size={[0.8, 2.0]} ry={Math.PI} map={m.banner} />
        </>
      )}
      {/* Two real lights only: the warm room, and the deck by the door. */}
      <pointLight position={[0.2, 5.6, -0.4]} color="#ffb060" intensity={26} distance={7} decay={2} />
      <pointLight position={[-2.6, 5.2, 1.6]} color="#ffb870" intensity={12} distance={5} decay={2} />
    </group>
  );
}
