"use client";

/**
 * Marketing Station (core-marketing-station): the Chimp Arena broadcast station,
 * built from the property's NFT art (Meshy model) and finished in code: the LED
 * marquee that scrolls round the roof edge, the broadcast sign and wall panels
 * with their exact text, the banner, the crown on the big dish, signal rings
 * pulsing out of the dish, blinking mast beacons and a LIVE screen.
 * Checklist: docs/property-details/marketing-station.md.
 *
 * Coordinates are metres in the building's own space (see hero-model.tsx),
 * front facing +z. Measured with /astroworld/model-preview?m=station (flat view
 * and the __mpProbe ray probe): marquee band x -4.61..5.34, z -3.95..2.68,
 * y 4.1..5.1; walls x -4.35 / 4.92, back z -3.63, glass front z 2.11, sign
 * band over the doors z 2.33; roof y 5.22; dish centre about (-0.5, 7.9, 0.5).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { HeroModel } from "./hero-model";
import { loadCrown } from "./neon-cantina-signs";
import { boxPanel } from "./box-signs";
import { clubBanner } from "./founders-club-signs";
import { broadcastSign, dishCrown, listPanel, liveScreen, marqueeTile, shoutTile } from "./station-signs";
import { passportStore } from "./passport-state";
import { Banner, neon, Sign, Tube, type Seg } from "./founders-club-parts";

export const STATION_URL = "/models/env/marketing-station.glb";
export const SPAN = 12;

const AMBER = neon("#ffb45a", 1.5);
const PINK = neon("#ff3fd2", 1.7);

/* --------------------------------- marquee --------------------------------- */

/** The band's four faces: centre, size along the face, and which way it looks. */
const BAND_Y = 4.6, BAND_H = 0.86, TILE_M = BAND_H * 8; // one tile is 8:1
const BAND: { at: [number, number, number]; w: number; ry: number }[] = [
  { at: [0.365, BAND_Y, 2.72], w: 9.95, ry: 0 },
  { at: [5.38, BAND_Y, -0.635], w: 6.63, ry: Math.PI / 2 },
  { at: [0.365, BAND_Y, -3.99], w: 9.95, ry: Math.PI },
  { at: [-4.65, BAND_Y, -0.635], w: 6.63, ry: -Math.PI / 2 },
];

/** The roof-edge screen: the same message running round all four sides. */
function Marquee({ tile }: { tile: THREE.Texture }) {
  const faces = useMemo(() => {
    return BAND.map((b, i) => {
      const t = tile.clone();
      t.wrapS = THREE.RepeatWrapping;
      t.repeat.set(b.w / TILE_M, 1);
      // each face picks up where the last one ended, so the text turns the corner
      t.offset.x = BAND.slice(0, i).reduce((sum, p) => sum + p.w / TILE_M, 0);
      t.needsUpdate = true;
      return t;
    });
  }, [tile]);
  useEffect(() => () => faces.forEach((t) => t.dispose()), [faces]);
  const live = useRef<THREE.Texture[] | null>(null);
  useEffect(() => { live.current = faces; }, [faces]);
  useFrame((_, dt) => {
    live.current?.forEach((t) => { t.offset.x += dt * 0.07; });
  });
  return (
    <group>
      {BAND.map((b, i) => (
        <mesh key={i} position={b.at} rotation={[0, b.ry, 0]} renderOrder={2}>
          <planeGeometry args={[b.w, BAND_H]} />
          <meshBasicMaterial map={faces[i]} color={[1.25, 1.25, 1.25]} toneMapped={false} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
      ))}
    </group>
  );
}

/* ------------------------------- signal rings ------------------------------- */

/** Where the big dish points: up and forward, about 36 degrees above level. */
const DISH = new THREE.Vector3(-0.5, 7.9, 0.75);
const AXIS = new THREE.Vector3(0, 0.59, 0.81).normalize();
const RING_COUNT = 3, RING_TRAVEL = 5.5;

/** Rings pulsing out of the dish along its axis: the station is on air. */
function SignalRings() {
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const mats = useMemo(() => Array.from({ length: RING_COUNT }, () => new THREE.MeshBasicMaterial({ color: "#ff6fe0", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })), []);
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), AXIS), []);
  const live = useRef<THREE.MeshBasicMaterial[] | null>(null);
  useEffect(() => { live.current = mats; }, [mats]);
  useFrame(({ clock }) => {
    const m = live.current;
    if (!m) return;
    rings.current.forEach((ring, i) => {
      if (!ring) return;
      const t = (clock.elapsedTime * 0.28 + i / RING_COUNT) % 1; // 0 at the dish, 1 far out
      ring.position.copy(DISH).addScaledVector(AXIS, 0.6 + t * RING_TRAVEL);
      ring.scale.setScalar(0.7 + t * 2.1);
      m[i].opacity = Math.sin(t * Math.PI) * 0.5; // fade in leaving the dish, fade out with distance
    });
  });
  return (
    <group>
      {mats.map((m, i) => (
        <mesh key={i} ref={(r) => { rings.current[i] = r; }} quaternion={quat} material={m} renderOrder={5}>
          <torusGeometry args={[1, 0.035, 8, 48]} />
        </mesh>
      ))}
    </group>
  );
}

/* --------------------------- beacons and LIVE dot --------------------------- */

const RED = neon("#ff3030", 2.4);
const BEACONS: [number, number, number][] = [[-3.45, 11.0, 0.6], [2.95, 12.25, 1.2], [4.9, 9.5, 1.7]];
/** Red beacons on the mast tops, blinking out of step, and the dot beside LIVE on the studio screen. */
function Blinkers() {
  const lamps = useRef<(THREE.Mesh | null)[]>([]);
  const dot = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    lamps.current.forEach((m, i) => { if (m) m.visible = (t + i * 0.55) % 1.7 < 0.4; });
    if (dot.current) dot.current.visible = t % 1.2 < 0.7;
  });
  return (
    <group>
      {BEACONS.map((p, i) => (
        <mesh key={i} ref={(m) => { lamps.current[i] = m; }} position={p} material={RED}>
          <sphereGeometry args={[0.1, 10, 8]} />
        </mesh>
      ))}
      <mesh ref={dot} position={[-0.86, 2.2, 2.16]} material={RED}>
        <circleGeometry args={[0.05, 14]} />
      </mesh>
    </group>
  );
}

/* --------------------------------- strips --------------------------------- */

const STRIPS: Seg[] = [
  // the entrance pillars: pink below, amber above, as in the art
  { a: [-2.95, 1.3, 2.43], b: [-2.95, 2.6, 2.43], r: 0.03, m: PINK },
  { a: [2.38, 1.3, 2.46], b: [2.38, 2.7, 2.46], r: 0.03, m: PINK },
  { a: [-2.95, 3.1, 2.43], b: [-2.95, 3.85, 2.43], m: AMBER },
  { a: [2.3, 3.1, 2.46], b: [2.3, 3.85, 2.46], m: AMBER },
  { a: [-2.4, 0.5, 2.75], b: [1.9, 0.5, 2.75], r: 0.016, m: AMBER }, // step riser
  // back wall: amber strips either side of the sign
  { a: [-3.9, 0.5, -3.69], b: [-3.9, 3.8, -3.69], m: AMBER },
  { a: [4.5, 0.5, -3.69], b: [4.5, 3.8, -3.69], m: AMBER },
];

/* ----------------------------------- signs ----------------------------------- */

type Maps = Record<"tile" | "sign" | "left" | "right" | "unit" | "banner" | "live" | "dish", THREE.Texture>;
function useSigns() {
  const [maps, setMaps] = useState<Maps | null>(null);
  useEffect(() => {
    let live = true;
    let made: Maps | null = null;
    Promise.all([loadCrown(), document.fonts.ready]).then(([img]) => {
      if (!live) return;
      made = {
        tile: marqueeTile(img),
        sign: broadcastSign(img),
        left: listPanel(null, null, ["NEWS", "EVENTS", "CREATORS", "COMMUNITY", "ALWAYS ON"]),
        right: listPanel(img, ["CHIMP", "ARENA"], ["SIGNAL", "STORIES", "PEOPLE", "CULTURE", "EVERYWHERE"]),
        unit: boxPanel(img),
        banner: clubBanner(img),
        live: liveScreen(img),
        dish: dishCrown(img),
      };
      setMaps(made);
    });
    return () => {
      live = false;
      if (made) Object.values(made).forEach((t) => t.dispose());
    };
  }, []);
  return maps;
}

/** While a player's shout-out is running (see passport-state.ts), the marquee carries their name. */
function useShoutTile() {
  const name = useSyncExternalStore(passportStore.subscribe, () => passportStore.get().shout?.name ?? null, () => null);
  const [tile, setTile] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!name) return;
    let live = true;
    let made: THREE.Texture | null = null;
    loadCrown().then((img) => {
      if (!live) return;
      made = shoutTile(img, name);
      setTile(made);
    });
    return () => {
      live = false;
      made?.dispose();
      setTile(null);
    };
  }, [name]);
  return name ? tile : null;
}

export function MarketingStation({ signs = true }: { signs?: boolean }) {
  const loaded = useSigns();
  const m = signs ? loaded : null;
  const shout = useShoutTile();
  return (
    <group>
      <HeroModel url={STATION_URL} width={SPAN} span="max" tone={0.85} />
      {STRIPS.map((s, i) => <Tube key={i} {...s} />)}
      <SignalRings />
      <Blinkers />
      {m && (
        <>
          <Marquee tile={shout ?? m.tile} />
          {/* front */}
          <Sign at={[-0.25, 3.5, 2.38]} size={[4.2, 0.79]} map={m.sign} glow={1.15} />
          <Sign at={[-3.62, 2.2, 2.28]} size={[0.92, 1.72]} map={m.left} glow={1.1} />
          <Sign at={[3.55, 2.95, 2.27]} size={[0.92, 1.72]} map={m.right} glow={1.1} />
          <Sign at={[-0.5, 2.3, 2.15]} size={[1.05, 0.66]} map={m.live} glow={1.2} />
          <Sign at={[4.15, 1.4, 3.64]} size={[1.0, 1.0]} map={m.unit} glow={1.05} />
          {/* the roof banner, readable from both sides */}
          <Banner at={[-5.4, 5.7, 1.2]} size={[1.1, 2.4]} ry={0} map={m.banner} />
          <Banner at={[-5.4, 5.7, 1.06]} size={[1.1, 2.4]} ry={Math.PI} map={m.banner} />
          {/* the crown on the big dish, tilted with the dish face */}
          <mesh position={[DISH.x, DISH.y + 0.1, DISH.z + 0.35]} rotation={[-0.63, 0, 0]} renderOrder={3}>
            <planeGeometry args={[1.7, 1.28]} />
            <meshBasicMaterial map={m.dish} transparent color={[1.25, 1.25, 1.25]} toneMapped={false} depthWrite={false} />
          </mesh>
          {/* back and sides: the station's name again, and the two word panels */}
          <Sign at={[0.3, 2.2, -3.68]} size={[5.6, 1.05]} ry={Math.PI} map={m.sign} glow={1.15} />
          <Sign at={[-4.4, 2.2, -1.0]} size={[1.3, 2.44]} ry={-Math.PI / 2} map={m.left} glow={1.1} />
          <Sign at={[4.97, 2.2, -1.0]} size={[1.3, 2.44]} ry={Math.PI / 2} map={m.right} glow={1.1} />
        </>
      )}
      {/* Two real lights only: the studio glow on the steps, and pink under the dish. */}
      <pointLight position={[0, 1.8, 3.6]} color="#a070ff" intensity={18} distance={6} decay={2} />
      <pointLight position={[-0.5, 6.6, 1.6]} color="#ff4fd8" intensity={20} distance={7} decay={2} />
    </group>
  );
}
