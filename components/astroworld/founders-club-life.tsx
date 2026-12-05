"use client";

/**
 * Founders Club II, the parts that make it whole and alive:
 *  - ClubExterior: the left and back walls (blank in the Meshy model, because
 *    the NFT art hides them behind neighbours) get signs, posters, banners and light
 *  - Marquee: chasing bulbs round the main signs
 *  - ClubRoof: two searchlights sweeping the sky
 *  - ClubInterior: the room seen through both doors: carpet, chandeliers, a bar
 *    stocked with the Astrochimpz collection, a lit dance floor, DJ booth with a
 *    moving equaliser, booths and sweeping spot beams
 *
 * Measured (model space, see founders-club.tsx): left wall x -4.23, back wall
 * z -5.78, both about 5.6 m high; roof top y 8.18; room x -3.7..2.7,
 * z -5.27..3.7, floor y 0.5, ceiling y 5.34.
 * Everything animates from one useFrame per component; no extra real lights.
 */
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { CollectionBottles, type ShelfLayout } from "./neon-cantina-bottles";
import { ModelErrorBoundary } from "./model-error-boundary";
import { Banner, BRASS, CARPET, GOLD_GLOW, LACQUER, neon, PINK_GLOW, Sign, Tube, VELVET, type Seg } from "./founders-club-parts";
import type { ClubMaps } from "./founders-club";

const LEFT_X = -4.23, BACK_Z = -5.78, FLOOR = 0.53;

/* ------------------------------ outside walls ------------------------------ */

const LX = LEFT_X - 0.05, BZ = BACK_Z - 0.05;
const WALL_STRIPS: Seg[] = [
  // left wall: warm pilaster strips either side of the sign and banners, pink cornice line
  ...[-5.35, -2.95, 1.35, 3.75].map((z): Seg => ({ a: [LX, 0.4, z], b: [LX, 5.2, z] })),
  { a: [LX, 5.45, -5.6], b: [LX, 5.45, 4.0], r: 0.03, m: PINK_GLOW },
  { a: [LX, 0.28, -5.6], b: [LX, 0.28, 4.0], r: 0.016 },
  // back wall: strips between the three posters, pink cornice line
  ...[-4.0, -1.7, 0.7, 3.0].map((x): Seg => ({ a: [x, 0.4, BZ], b: [x, 5.2, BZ] })),
  { a: [-4.1, 5.45, BZ], b: [3.1, 5.45, BZ], r: 0.03, m: PINK_GLOW },
  { a: [-4.1, 0.28, BZ], b: [3.1, 0.28, BZ], r: 0.016 },
];

export function ClubExterior({ maps }: { maps: ClubMaps }) {
  return (
    <group>
      {WALL_STRIPS.map((s, i) => <Tube key={i} {...s} />)}
      {/* left wall: the club's sign again, between two banners */}
      <Sign at={[LX - 0.01, 3.3, -0.8]} size={[3.3, 1.61]} ry={-Math.PI / 2} map={maps.sign} />
      <Banner at={[LX - 0.02, 3.3, -4.15]} size={[0.8, 2.05]} ry={-Math.PI / 2} map={maps.banner} />
      <Banner at={[LX - 0.02, 3.3, 2.55]} size={[0.8, 2.05]} ry={-Math.PI / 2} map={maps.banner} />
      {/* back wall: three light-box posters, one word each */}
      {[1.85, -0.5, -2.85].map((x, i) => (
        <Sign key={i} at={[x, 2.75, BZ - 0.01]} size={[1.75, 3.0]} ry={Math.PI} map={maps.posters[i]} glow={1.12} />
      ))}
    </group>
  );
}

/* --------------------------------- marquee --------------------------------- */

const BULB_ON = neon("#ffe2a6", 2.1);
const BULB_DIM = new THREE.MeshBasicMaterial({ color: "#6b4a1e", toneMapped: false });

/** Bulbs round a sign that chase in two alternating sets, like a theatre marquee. */
export function Marquee({ at, size, ry = 0 }: { at: [number, number, number]; size: [number, number]; ry?: number }) {
  const sets = useMemo(() => {
    const [w, h] = size;
    const pts: [number, number][] = [];
    const nx = Math.round(w / 0.22), ny = Math.round(h / 0.22);
    for (let i = 0; i <= nx; i++) pts.push([-w / 2 + (i * w) / nx, h / 2]);
    for (let i = 1; i <= ny; i++) pts.push([w / 2, h / 2 - (i * h) / ny]);
    for (let i = 1; i <= nx; i++) pts.push([w / 2 - (i * w) / nx, -h / 2]);
    for (let i = 1; i < ny; i++) pts.push([-w / 2, -h / 2 + (i * h) / ny]);
    const geo = new THREE.SphereGeometry(0.032, 8, 6);
    const mat = new THREE.Matrix4();
    return [0, 1].map((k) => {
      const mine = pts.filter((_, i) => i % 2 === k);
      const m = new THREE.InstancedMesh(geo, k === 0 ? BULB_ON : BULB_DIM, mine.length);
      mine.forEach(([x, y], i) => m.setMatrixAt(i, mat.makeTranslation(x, y, 0)));
      return m;
    });
  }, [size]);
  useEffect(() => () => { sets[0].geometry.dispose(); sets.forEach((m) => m.dispose()); }, [sets]);
  const live = useRef<THREE.InstancedMesh[] | null>(null);
  useEffect(() => { live.current = sets; }, [sets]);
  const step = useRef(-1);
  useFrame(({ clock }) => {
    const k = Math.floor(clock.elapsedTime / 0.45) % 2;
    const m = live.current;
    if (!m || k === step.current) return;
    step.current = k;
    m[0].material = k === 0 ? BULB_ON : BULB_DIM;
    m[1].material = k === 0 ? BULB_DIM : BULB_ON;
  });
  return (
    <group position={at} rotation={[0, ry, 0]}>
      {sets.map((m, i) => <primitive key={i} object={m} />)}
    </group>
  );
}

/* -------------------------------- searchlights -------------------------------- */

function beamMaterial(hex: string, opacity: number) {
  return new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
}
const SKY_BEAMS = [
  { at: [-2.9, 8.2, -4.2] as const, mat: beamMaterial("#ff8ae6", 0.07), speed: 0.23, phase: 0 },
  { at: [1.6, 8.2, -4.2] as const, mat: beamMaterial("#ffd28a", 0.07), speed: -0.19, phase: 2.1 },
];
const LAMP_BODY = new THREE.MeshStandardMaterial({ color: "#1c1820", metalness: 0.8, roughness: 0.4 });

/** Two searchlights on the roof sweeping the sky: the club is open, come and find it. */
export function ClubRoof() {
  const heads = useRef<(THREE.Group | null)[]>([]);
  // open cone, narrow at the lamp; built along +y from the pivot
  const cone = useMemo(() => new THREE.CylinderGeometry(2.6, 0.18, 34, 20, 1, true).translate(0, 17, 0), []);
  useEffect(() => () => cone.dispose(), [cone]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    SKY_BEAMS.forEach((b, i) => {
      const h = heads.current[i];
      if (!h) return;
      h.rotation.y = t * b.speed + b.phase;
      h.rotation.z = 0.5 + Math.sin(t * 0.31 + b.phase) * 0.22; // tilt off vertical, nodding slowly
    });
  });
  return (
    <group>
      {SKY_BEAMS.map((b, i) => (
        <group key={i} position={[b.at[0], b.at[1], b.at[2]]}>
          <mesh position={[0, 0.15, 0]} material={LAMP_BODY}>
            <cylinderGeometry args={[0.32, 0.38, 0.3, 14]} />
          </mesh>
          <group ref={(g) => { heads.current[i] = g; }} position={[0, 0.4, 0]}>
            <mesh material={LAMP_BODY}>
              <cylinderGeometry args={[0.26, 0.2, 0.45, 14]} />
            </mesh>
            <mesh position={[0, 0.24, 0]} material={i === 0 ? PINK_GLOW : GOLD_GLOW}>
              <cylinderGeometry args={[0.2, 0.2, 0.03, 14]} />
            </mesh>
            <mesh geometry={cone} material={b.mat} renderOrder={5} />
          </group>
        </group>
      ))}
    </group>
  );
}

/* ---------------------------------- interior ---------------------------------- */

/** Tiers of warm crystal lights on brass rings; seen through the doors. */
function Chandelier({ at, scale = 1 }: { at: [number, number, number]; scale?: number }) {
  const bulbs = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 8, 6), neon("#ffe9c4", 2.1), 54);
    const mat = new THREE.Matrix4();
    let n = 0;
    [[0.62, 0, 22], [0.44, -0.2, 16], [0.27, -0.4, 11], [0.1, -0.58, 5]].forEach(([r, y, count]) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        m.setMatrixAt(n++, mat.makeTranslation(Math.cos(a) * r, y - 0.05, Math.sin(a) * r));
      }
    });
    m.count = n;
    return m;
  }, []);
  useEffect(() => () => { bulbs.geometry.dispose(); (bulbs.material as THREE.Material).dispose(); bulbs.dispose(); }, [bulbs]);
  return (
    <group position={at} scale={scale}>
      <mesh position={[0, 0.55, 0]} material={BRASS}>
        <cylinderGeometry args={[0.012, 0.012, 1.1, 6]} />
      </mesh>
      {[[0.62, 0], [0.44, -0.2], [0.27, -0.4]].map(([r, y], i) => (
        <mesh key={i} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={BRASS}>
          <torusGeometry args={[r, 0.014, 6, 40]} />
        </mesh>
      ))}
      <primitive object={bulbs} />
    </group>
  );
}

/** Back bar along the far wall, facing the front doors: the collection again, one bottle per character. */
const BAR = { x: [-3.0, 2.0] as const, z: -4.05, top: FLOOR + 1.1 };
const BAR_SHELVES: ShelfLayout = {
  common: { y: FLOOR + 1.35, x: [-3.2, 2.2] },
  rare: { y: FLOOR + 1.98, x: [-3.2, 2.2] },
  one_of_one: { y: FLOOR + 2.62, x: [-1.5, 0.5] },
};
const SHELF_BOARD = new THREE.MeshStandardMaterial({ color: "#141018", metalness: 0.6, roughness: 0.5 });

function Bar() {
  const w = BAR.x[1] - BAR.x[0], cx = (BAR.x[0] + BAR.x[1]) / 2;
  return (
    <group>
      {/* counter: dark lacquer front, gold light under the lip and at the foot */}
      <mesh position={[cx, FLOOR + 0.54, BAR.z]} material={LACQUER}>
        <boxGeometry args={[w, 1.08, 0.6]} />
      </mesh>
      <mesh position={[cx, BAR.top, BAR.z]} material={LACQUER}>
        <boxGeometry args={[w + 0.2, 0.06, 0.78]} />
      </mesh>
      <Tube a={[BAR.x[0], BAR.top - 0.06, BAR.z + 0.4]} b={[BAR.x[1], BAR.top - 0.06, BAR.z + 0.4]} r={0.014} />
      <Tube a={[BAR.x[0], FLOOR + 0.05, BAR.z + 0.32]} b={[BAR.x[1], FLOOR + 0.05, BAR.z + 0.32]} r={0.012} m={PINK_GLOW} />
      {/* brass stools */}
      {[-2.4, -1.2, 0, 1.2].map((x) => (
        <group key={x} position={[x + 0.1, FLOOR, BAR.z + 0.85]}>
          <mesh position={[0, 0.36, 0]} material={BRASS}>
            <cylinderGeometry args={[0.025, 0.025, 0.72, 8]} />
          </mesh>
          <mesh position={[0, 0.02, 0]} material={BRASS}>
            <cylinderGeometry args={[0.19, 0.21, 0.04, 16]} />
          </mesh>
          <mesh position={[0, 0.76, 0]} material={VELVET}>
            <cylinderGeometry args={[0.2, 0.18, 0.1, 18]} />
          </mesh>
        </group>
      ))}
      {/* shelves on the back wall with a warm edge light each */}
      {Object.values(BAR_SHELVES).map((s, i) => (
        <group key={i}>
          <mesh position={[(s.x[0] + s.x[1]) / 2, s.y - 0.015, -5.08]} material={SHELF_BOARD}>
            <boxGeometry args={[s.x[1] - s.x[0] + 0.1, 0.03, 0.32]} />
          </mesh>
          <Tube a={[s.x[0], s.y - 0.03, -4.92]} b={[s.x[1], s.y - 0.03, -4.92]} r={0.011} />
        </group>
      ))}
      <ModelErrorBoundary fallback={null} what="Founders Club bottle labels">
        <CollectionBottles shelves={BAR_SHELVES} rowZ={-5.08} size={0.85} />
      </ModelErrorBoundary>
    </group>
  );
}

/** A lit dance floor: tiles that change colour to a slow beat. */
const TILE = 0.88, GRID = 4;
const FLOOR_AT: [number, number] = [-0.5, 0.75];
const TILE_COLOURS = ["#ff3fd2", "#ffb84a", "#7a4dff", "#35d6ff"].map((c) => new THREE.Color(c));
function DanceFloor() {
  const tiles = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(TILE - 0.06, 0.03, TILE - 0.06), new THREE.MeshBasicMaterial({ toneMapped: false }), GRID * GRID);
    const mat = new THREE.Matrix4();
    for (let i = 0; i < GRID * GRID; i++) {
      const gx = i % GRID, gz = Math.floor(i / GRID);
      m.setMatrixAt(i, mat.makeTranslation(FLOOR_AT[0] + (gx - (GRID - 1) / 2) * TILE, FLOOR + 0.02, FLOOR_AT[1] + (gz - (GRID - 1) / 2) * TILE));
      m.setColorAt(i, TILE_COLOURS[0]);
    }
    return m;
  }, []);
  useEffect(() => () => { tiles.geometry.dispose(); (tiles.material as THREE.Material).dispose(); tiles.dispose(); }, [tiles]);
  const live = useRef<THREE.InstancedMesh | null>(null);
  useEffect(() => { live.current = tiles; }, [tiles]);
  const beat = useRef(-1);
  const colour = useRef<THREE.Color | null>(null);
  useFrame(({ clock }) => {
    const b = Math.floor(clock.elapsedTime / 0.5); // 120 beats a minute
    const tiles = live.current;
    if (!tiles || b === beat.current) return;
    beat.current = b;
    const c = (colour.current ??= new THREE.Color());
    for (let i = 0; i < GRID * GRID; i++) {
      const gx = i % GRID, gz = Math.floor(i / GRID);
      const on = (gx + gz + b) % 2 === 0;
      // lit tiles sit just under the glow threshold so the floor colours the room without blinding it
      c.copy(TILE_COLOURS[(gx * 3 + gz + b) % TILE_COLOURS.length]).multiplyScalar(on ? 0.95 : 0.22);
      tiles.setColorAt(i, c);
    }
    if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
  });
  return <primitive object={tiles} />;
}

/** DJ booth against the left wall (seen from the side entrance): desk, two turning decks, an equaliser wall. */
const EQ_BARS = 14;
const EQ_MATS = [neon("#ff3fd2", 1.5), neon("#ffb84a", 1.4), neon("#35d6ff", 1.4)];
function DjBooth() {
  const bars = useRef<(THREE.Mesh | null)[]>([]);
  const decks = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    bars.current.forEach((m, i) => {
      if (!m) return;
      // each bar follows its own mix of two rhythms, so the wall looks like music rather than a wave
      const v = 0.25 + 0.75 * Math.abs(Math.sin(t * (2.1 + (i % 5) * 0.7) + i * 1.7) * Math.sin(t * 0.9 + i));
      m.scale.y = v;
      m.position.y = FLOOR + 1.5 + (v * 1.9) / 2;
    });
    decks.current.forEach((m) => { if (m) m.rotation.y += dt * 2.4; });
  });
  const X = -3.55; // just off the left inside wall (x -3.7)
  return (
    <group>
      {/* equaliser wall */}
      {Array.from({ length: EQ_BARS }, (_, i) => (
        <mesh key={i} ref={(m) => { bars.current[i] = m; }} position={[X, FLOOR + 2, -2.45 + i * 0.2]} material={EQ_MATS[i % 3]}>
          <boxGeometry args={[0.05, 1.9, 0.13]} />
        </mesh>
      ))}
      {/* desk on a low stage */}
      <mesh position={[X + 0.7, FLOOR + 0.1, -1.15]} material={SHELF_BOARD}>
        <boxGeometry args={[1.5, 0.2, 3.2]} />
      </mesh>
      <mesh position={[X + 1.0, FLOOR + 0.72, -1.15]} material={LACQUER}>
        <boxGeometry args={[0.6, 1.05, 2.3]} />
      </mesh>
      <Tube a={[X + 1.31, FLOOR + 1.2, -2.28]} b={[X + 1.31, FLOOR + 1.2, -0.02]} r={0.014} m={PINK_GLOW} />
      {[-1.75, -0.55].map((z, i) => (
        <mesh key={z} ref={(m) => { decks.current[i] = m; }} position={[X + 1.0, FLOOR + 1.27, z]} material={BRASS}>
          <cylinderGeometry args={[0.24, 0.24, 0.03, 6]} />
        </mesh>
      ))}
    </group>
  );
}

/** Velvet booths with small tables and a candle, either side of the front doors. */
const CANDLE = neon("#ffb04a", 1.5);
function Booth({ at, ry }: { at: [number, number, number]; ry: number }) {
  return (
    <group position={at} rotation={[0, ry, 0]}>
      <mesh position={[0, 0.24, 0]} material={VELVET}>
        <boxGeometry args={[1.9, 0.48, 0.62]} />
      </mesh>
      <mesh position={[0, 0.7, -0.26]} material={VELVET}>
        <boxGeometry args={[1.9, 0.9, 0.14]} />
      </mesh>
      <mesh position={[0, 0.36, 0.85]} material={BRASS}>
        <cylinderGeometry args={[0.03, 0.03, 0.72, 8]} />
      </mesh>
      <mesh position={[0, 0.73, 0.85]} material={LACQUER}>
        <cylinderGeometry args={[0.34, 0.34, 0.04, 20]} />
      </mesh>
      <mesh position={[0, 0.8, 0.85]} material={CANDLE}>
        <cylinderGeometry args={[0.04, 0.04, 0.09, 10]} />
      </mesh>
    </group>
  );
}

/** Three coloured spot beams from the ceiling, sweeping the dance floor. */
const SPOTS = [
  { x: -1.8, mat: beamMaterial("#ff5ae0", 0.045), speed: 0.9, phase: 0 },
  { x: -0.5, mat: beamMaterial("#ffc56a", 0.04), speed: -0.7, phase: 1.4 },
  { x: 0.8, mat: beamMaterial("#5ad8ff", 0.045), speed: 1.1, phase: 2.9 },
];
function SpotBeams() {
  const heads = useRef<(THREE.Group | null)[]>([]);
  const cone = useMemo(() => new THREE.CylinderGeometry(0.05, 0.55, 4.6, 16, 1, true).translate(0, -2.3, 0), []);
  useEffect(() => () => cone.dispose(), [cone]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    SPOTS.forEach((s, i) => {
      const h = heads.current[i];
      if (!h) return;
      h.rotation.x = Math.sin(t * s.speed + s.phase) * 0.35;
      h.rotation.z = Math.cos(t * s.speed * 0.8 + s.phase) * 0.3;
    });
  });
  return (
    <group>
      {SPOTS.map((s, i) => (
        <group key={i} ref={(g) => { heads.current[i] = g; }} position={[s.x, 5.2, 0.75]}>
          <mesh geometry={cone} material={s.mat} renderOrder={5} />
        </group>
      ))}
    </group>
  );
}

export function ClubInterior() {
  return (
    <group>
      {/* wine-red carpet over Meshy's pale interior floor, kept inside the walls */}
      <mesh position={[-0.5, FLOOR, -0.78]} rotation={[-Math.PI / 2, 0, 0]} material={CARPET}>
        <planeGeometry args={[6.4, 8.9]} />
      </mesh>
      <Chandelier at={[-0.2, 3.9, 1.9]} />
      <Chandelier at={[-0.5, 3.6, -2.2]} scale={0.8} />
      <Bar />
      <DanceFloor />
      <DjBooth />
      <SpotBeams />
      <Booth at={[1.95, FLOOR, 2.9]} ry={-Math.PI / 2} />
      <Booth at={[-2.2, FLOOR, 3.2]} ry={Math.PI} />
    </group>
  );
}
