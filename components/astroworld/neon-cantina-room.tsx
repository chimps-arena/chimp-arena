"use client";

/**
 * The Story Room: the Neon Cantina's back room, behind the bar. You walk in by
 * the door in the left wall (walls and camera: interiors.ts). Inside: the crew
 * wall with every Astrochimpz character framed, three booths under the back
 * windows, a jukebox. From behind, the building now shows lit windows instead
 * of a blank wall.
 *
 * The room's shell was cut out of the model (scripts/cut-boxes/neon-cantina-room.json);
 * everything here is drawn in its place. Coordinates are the Neon Cantina's own
 * space (see neon-cantina.tsx). The room's light is painted into its surfaces
 * (neon-cantina-room-skins.ts): it adds no real lights.
 */
import { useEffect, useMemo, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { loadCrown, mainSign } from "./neon-cantina-signs";
import { crewPlate, crewWall, jukeboxFace, neonLines, ribbedMetal, roomCeiling, roomFloor, roomWall, storyRoomSign } from "./neon-cantina-room-skins";

/** Inside faces of the room. */
const X = 5.2, Z_FRONT = -0.975, Z_BACK = -5.05, FLOOR = 0.11, TOP = 3.35;
const DEPTH = Z_FRONT - Z_BACK, MID_Z = (Z_FRONT + Z_BACK) / 2, HEIGHT = TOP - FLOOR;
/** Door in the left wall: z from..to and height. */
const DOOR = { z: [-2.7, -1.1] as const, h: 2.5 };
/** The three back windows: x from..to; they run from sill to head. */
const WINDOWS: [number, number][] = [[-4.6, -1.8], [-1.4, 1.4], [1.8, 4.6]];
const SILL = 1.0, HEAD = 2.9;
const BOOTHS = [-3.2, 0, 3.2];

const neon = (hex: string, k = 1.8) => {
  const m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
  m.color.multiplyScalar(k);
  return m;
};
const PINK_TUBE = neon("#ff3fd2");
const CYAN_TUBE = neon("#3fdcff");
const BULB = neon("#ffd59a", 2.2);
const FLAME = neon("#ffe2a8", 2.4);
const CANDLE = neon("#ffb04a", 1.35);
/** Self-lit a little, so the furniture reads at night without a lamp in the room. */
const lit = (color: string, glow: number, rough = 0.6, metal = 0.1) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: rough, metalness: metal });
const VELVET = lit("#7a1450", 0.55, 0.9, 0);
const VELVET_DARK = lit("#4a0c34", 0.5, 0.9, 0);
const TIMBER = lit("#3a2418", 0.5, 0.55);
const DARK_METAL = lit("#2b2730", 0.35, 0.45, 0.8);
const BRASS = lit("#a8823a", 0.35, 0.35, 0.9);
const PLUM = new THREE.MeshBasicMaterial({ color: "#1c0f26", toneMapped: false });
const GLASS = new THREE.MeshBasicMaterial({ color: "#ff7fe0", transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const TUMBLER = new THREE.MeshStandardMaterial({ color: "#e8dcef", roughness: 0.05, transparent: true, opacity: 0.35 });
const DRINK = new THREE.MeshStandardMaterial({ color: "#c46a1c", roughness: 0.2, transparent: true, opacity: 0.85, emissive: "#5a2408", emissiveIntensity: 0.8 });
const HOOD = new THREE.MeshStandardMaterial({ color: "#3a3036", metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide, emissive: "#3a3036", emissiveIntensity: 0.3 });

/** The jukebox's arch runs through the colours. (Outside the component: it changes a shared material.) */
const JUKE_TUBE = neon("#ff3fd2");
const hue = new THREE.Color();
function cycleJukebox(t: number) {
  JUKE_TUBE.color.copy(hue.setHSL((t * 0.07) % 1, 1, 0.6)).multiplyScalar(1.8);
}

type Skins = {
  wall: THREE.Texture;
  crew: THREE.Texture | null;
  plate: THREE.Texture;
  floor: THREE.Texture;
  ceiling: THREE.Texture;
  metal: THREE.Texture;
  motto: THREE.Texture;
  doorSign: THREE.Texture;
  leftSign: THREE.Texture;
  back: THREE.Texture;
  juke: THREE.Texture;
};

/** The bottle-label sheet: one cell per character (see neon-cantina-bottles.tsx). Resolves null if it cannot load. */
function loadLabels(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "/astroworld/neon-cantina/labels.webp";
  });
}

function useSkins() {
  const [skins, setSkins] = useState<Skins | null>(null);
  useEffect(() => {
    let live = true;
    let made: Skins | null = null;
    Promise.all([loadCrown(), loadLabels(), document.fonts.ready]).then(([crown, labels]) => {
      if (!live) return;
      made = {
        wall: roomWall(),
        crew: labels ? crewWall(labels) : null,
        plate: crewPlate(),
        floor: roomFloor(),
        ceiling: roomCeiling(),
        metal: ribbedMetal(),
        motto: neonLines(["GOOD CREWS", "BETTER STORIES"], ["#ff4fd8", "#4fe3ff"]),
        doorSign: storyRoomSign(crown, "none"),
        leftSign: storyRoomSign(crown, "left"),
        back: mainSign(),
        juke: jukeboxFace(),
      };
      setSkins(made);
    });
    return () => {
      live = false;
      if (made) Object.values(made).forEach((t) => t?.dispose());
    };
  }, []);
  return skins;
}

/** A flat painted surface that carries its own light. */
function Painted({ map, at, size, rot }: { map: THREE.Texture; at: [number, number, number]; size: [number, number]; rot: [number, number, number] }) {
  return (
    <mesh position={at} rotation={rot}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} toneMapped={false} />
    </mesh>
  );
}

/** A glowing sign (bright enough for the glow pass). */
function Sign({ map, at, size, ry, clear = false }: { map: THREE.Texture; at: [number, number, number]; size: [number, number]; ry: number; clear?: boolean }) {
  return (
    <mesh position={at} rotation={[0, ry, 0]} renderOrder={2}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} color={[1.35, 1.35, 1.35]} toneMapped={false} transparent blending={clear ? THREE.AdditiveBlending : THREE.NormalBlending} depthWrite={!clear} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

function Tube({ at, len, axis, mat, r = 0.03 }: { at: [number, number, number]; len: number; axis: "x" | "y" | "z"; mat: THREE.Material; r?: number }) {
  return (
    <mesh position={at} rotation={axis === "x" ? [0, 0, Math.PI / 2] : axis === "z" ? [Math.PI / 2, 0, 0] : [0, 0, 0]} material={mat}>
      <capsuleGeometry args={[r, len, 4, 8]} />
    </mesh>
  );
}

function Box({ at, size, mat }: { at: [number, number, number]; size: [number, number, number]; mat: THREE.Material }) {
  return (
    <mesh position={at} material={mat}>
      <boxGeometry args={size} />
    </mesh>
  );
}

/** Two benches facing across a table, a candle, two drinks, a pendant lamp above. */
function Booth({ x }: { x: number }) {
  const z = -4.33;
  return (
    <group position={[x, FLOOR, 0]}>
      {[-1, 1].map((s) => (
        <group key={s}>
          <Box at={[s * 0.93, 0.225, z]} size={[0.5, 0.45, 1.35]} mat={VELVET} />
          <Box at={[s * 1.16, 0.62, z]} size={[0.14, 1.24, 1.35]} mat={VELVET_DARK} />
          <Box at={[s * 1.16, 1.26, z]} size={[0.18, 0.05, 1.39]} mat={BRASS} />
        </group>
      ))}
      <Box at={[0, 0.78, z - 0.05]} size={[0.86, 0.06, 1.1]} mat={TIMBER} />
      <mesh position={[0, 0.39, z - 0.05]} material={DARK_METAL}>
        <cylinderGeometry args={[0.06, 0.2, 0.78, 12]} />
      </mesh>
      <mesh position={[0, 0.87, z - 0.05]} material={CANDLE}>
        <cylinderGeometry args={[0.06, 0.06, 0.13, 14, 1, true]} />
      </mesh>
      <mesh position={[0, 0.9, z - 0.05]} material={FLAME}>
        <sphereGeometry args={[0.022, 8, 6]} />
      </mesh>
      {[[-0.24, 0.25], [0.22, -0.3]].map(([dx, dz], i) => (
        <group key={i} position={[dx, 0.81, z + dz]}>
          <mesh position={[0, 0.08, 0]} material={TUMBLER}>
            <cylinderGeometry args={[0.06, 0.054, 0.16, 14, 1, true]} />
          </mesh>
          <mesh position={[0, 0.05, 0]} material={DRINK}>
            <cylinderGeometry args={[0.054, 0.05, 0.09, 14]} />
          </mesh>
        </group>
      ))}
      {/* pendant */}
      <group position={[0, 2.25 - FLOOR, z - 0.05]}>
        <mesh position={[0, 0.6, 0]} material={HOOD}>
          <cylinderGeometry args={[0.008, 0.008, 1.0, 6]} />
        </mesh>
        <mesh position={[0, 0.07, 0]} material={HOOD}>
          <cylinderGeometry args={[0.06, 0.24, 0.18, 20, 1, true]} />
        </mesh>
        <mesh material={BULB}>
          <sphereGeometry args={[0.065, 14, 10]} />
        </mesh>
      </group>
    </group>
  );
}

/** Against the right wall, facing into the room. */
function Jukebox({ face }: { face: THREE.Texture }) {
  useFrame(({ clock }) => cycleJukebox(clock.elapsedTime));
  return (
    <group position={[4.78, FLOOR, -2.2]} rotation={[0, -Math.PI / 2, 0]}>
      <Box at={[0, 0.65, 0]} size={[0.95, 1.3, 0.55]} mat={TIMBER} />
      <mesh position={[0, 1.3, 0]} rotation={[Math.PI / 2, 0, 0]} material={TIMBER}>
        <cylinderGeometry args={[0.475, 0.475, 0.55, 28]} />
      </mesh>
      <mesh position={[0, 0.8, 0.28]}>
        <planeGeometry args={[0.8, 1.2]} />
        <meshBasicMaterial map={face} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.3, 0.29]} material={JUKE_TUBE}>
        <torusGeometry args={[0.45, 0.03, 8, 28, Math.PI]} />
      </mesh>
      {[-0.45, 0.45].map((x) => (
        <Tube key={x} at={[x, 0.68, 0.29]} len={1.2} axis="y" mat={JUKE_TUBE} />
      ))}
      <Box at={[0, 0.03, 0.02]} size={[1.02, 0.06, 0.62]} mat={BRASS} />
    </group>
  );
}

/** The glazed back of the building: sill, head, piers, glass and neon; also the room's back wall from inside. */
function BackWindows({ metal }: { metal: THREE.Texture }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: metal, metalness: 0.6, roughness: 0.55, emissive: "#17131c", emissiveIntensity: 0.6 }), [metal]);
  useEffect(() => () => mat.dispose(), [mat]);
  const z = Z_BACK - 0.09, t = 0.18, w = X * 2 + 0.5;
  const piers: [number, number][] = [[-X - 0.25, WINDOWS[0][0]], [WINDOWS[0][1], WINDOWS[1][0]], [WINDOWS[1][1], WINDOWS[2][0]], [WINDOWS[2][1], X + 0.25]];
  const mid = (SILL + HEAD) / 2;
  return (
    <group>
      <Box at={[0, (SILL + 0.1) / 2, z]} size={[w, SILL - 0.1, t]} mat={mat} />
      <Box at={[0, (HEAD + 3.56) / 2, z]} size={[w, 3.56 - HEAD, t]} mat={mat} />
      {piers.map(([a, b], i) => (
        <Box key={i} at={[(a + b) / 2, mid, z]} size={[b - a, HEAD - SILL, t]} mat={mat} />
      ))}
      {/* side walls of the back room, past the end of the model's own walls */}
      {[-1, 1].map((s) => (
        <Box key={s} at={[s * (X + 0.16), 1.83, -4.215]} size={[t, 3.46, 2.03]} mat={mat} />
      ))}
      {/* roof of the back room */}
      <Box at={[0, 3.56, -4.2]} size={[w + 0.3, 0.12, 2.5]} mat={mat} />
      {WINDOWS.map(([a, b], i) => (
        <mesh key={i} position={[(a + b) / 2, mid, z]} material={GLASS}>
          <planeGeometry args={[b - a, HEAD - SILL]} />
        </mesh>
      ))}
      {/* neon outside: a line over and under the windows, a tube on each pier, one along the roof edge */}
      <Tube at={[0, HEAD + 0.06, z - 0.12]} len={w - 0.6} axis="x" mat={CYAN_TUBE} />
      <Tube at={[0, SILL - 0.06, z - 0.12]} len={w - 0.6} axis="x" mat={PINK_TUBE} />
      {piers.slice(1, 3).map(([a, b], i) => (
        <Tube key={i} at={[(a + b) / 2, mid, z - 0.12]} len={HEAD - SILL - 0.3} axis="y" mat={PINK_TUBE} />
      ))}
      <Tube at={[0, 3.66, -5.42]} len={w} axis="x" mat={PINK_TUBE} r={0.035} />
    </group>
  );
}

/** Frame and neon round the door in the left wall, seen from outside and in. */
function Door() {
  const [z0, z1] = DOOR.z;
  const mid = (z0 + z1) / 2, w = z1 - z0;
  return (
    <group>
      {[z0 - 0.08, z1 + 0.08].map((z) => (
        <Box key={z} at={[-5.36, FLOOR + (DOOR.h + 0.1) / 2 - 0.05, z]} size={[0.44, DOOR.h + 0.1, 0.16]} mat={DARK_METAL} />
      ))}
      <Box at={[-5.36, DOOR.h + 0.13, mid]} size={[0.44, 0.16, w + 0.32]} mat={DARK_METAL} />
      <Box at={[-5.36, 0.07, mid]} size={[0.5, 0.06, w]} mat={BRASS} />
      {[z0 - 0.08, z1 + 0.08].map((z) => (
        <Tube key={z} at={[-5.61, 1.35, z]} len={2.3} axis="y" mat={PINK_TUBE} />
      ))}
      <Tube at={[-5.61, DOOR.h + 0.15, mid]} len={w + 0.1} axis="z" mat={PINK_TUBE} />
    </group>
  );
}

export function NeonCantinaRoom() {
  const s = useSkins();
  if (!s) return null;
  const wallY = FLOOR + HEIGHT / 2;
  const leftLen = DOOR.z[0] - Z_BACK;
  return (
    <group>
      {/* shell, from inside */}
      <Painted map={s.floor} at={[0, FLOOR, MID_Z]} size={[X * 2, DEPTH]} rot={[-Math.PI / 2, 0, 0]} />
      <Painted map={s.ceiling} at={[0, TOP, MID_Z]} size={[X * 2, DEPTH]} rot={[Math.PI / 2, 0, 0]} />
      <Painted map={s.crew ?? s.wall} at={[0, wallY, Z_FRONT]} size={[X * 2, HEIGHT]} rot={[0, Math.PI, 0]} />
      <Painted map={s.wall} at={[X, wallY, MID_Z]} size={[DEPTH, HEIGHT]} rot={[0, -Math.PI / 2, 0]} />
      <Painted map={s.wall} at={[-X, wallY, Z_BACK + leftLen / 2]} size={[leftLen, HEIGHT]} rot={[0, Math.PI / 2, 0]} />
      <mesh position={[-X, (DOOR.h + TOP) / 2, (DOOR.z[0] + Z_FRONT) / 2]} rotation={[0, Math.PI / 2, 0]} material={PLUM}>
        <planeGeometry args={[Z_FRONT - DOOR.z[0], TOP - DOOR.h]} />
      </mesh>
      <BackWindows metal={s.metal} />
      <Door />

      {/* crew wall: brass plate and a ledge for drinks */}
      <Painted map={s.plate} at={[0, 0.72, Z_FRONT - 0.012]} size={[2.6, 0.244]} rot={[0, Math.PI, 0]} />
      <Box at={[0, 1.04, Z_FRONT - 0.15]} size={[8.6, 0.05, 0.28]} mat={TIMBER} />
      {[-3.4, -1.2, 1.1, 3.3].map((x, i) => (
        <group key={x} position={[x, 1.065, Z_FRONT - 0.15]}>
          <mesh position={[0, 0.06, 0]} material={i % 2 ? CANDLE : PINK_TUBE}>
            <cylinderGeometry args={[0.055, 0.055, 0.12, 14, 1, true]} />
          </mesh>
          <mesh position={[0, 0.08, 0]} material={FLAME}>
            <sphereGeometry args={[0.02, 8, 6]} />
          </mesh>
        </group>
      ))}

      {BOOTHS.map((x) => <Booth key={x} x={x} />)}
      <Jukebox face={s.juke} />
      {/* the house motto in neon over the jukebox */}
      <Sign map={s.motto} at={[X - 0.02, 2.55, -2.2]} size={[3.0, 0.75]} ry={-Math.PI / 2} clear />

      {/* outside: the way in, and the building's name across the back */}
      <Sign map={s.doorSign} at={[-5.6, 3.0, (DOOR.z[0] + DOOR.z[1]) / 2]} size={[1.9, 0.475]} ry={-Math.PI / 2} />
      <Sign map={s.leftSign} at={[-5.1, 3.15, 2.98]} size={[1.5, 0.375]} ry={0} />
      <Sign map={s.doorSign} at={[0, 3.23, Z_BACK - 0.19]} size={[2.2, 0.55]} ry={Math.PI} />
      <Sign map={s.back} at={[0, 5.9, -3.74]} size={[5.4, 1.5]} ry={Math.PI} />
    </group>
  );
}
