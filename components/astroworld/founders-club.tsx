"use client";

/**
 * Founders Club II (core-founders-club-2), "Chimp Club": the Meshy model built
 * from the property's NFT art, plus its exact signs, banners, kiosk plates,
 * rope line, chandelier and lights. Checklist: docs/property-details/founders-club-2.md.
 *
 * Coordinates are metres in the building's own space: centred on x/z, base on
 * y=0, scaled so its longer side (depth) is SPAN (see hero-model.tsx). The two
 * entrance facades face +z (front, plane z 4.14) and +x (side, plane x 3.20).
 * Positions were measured with /astroworld/model-preview?m=founders (flat views
 * and the __mpProbe ray probe); re-measure if the model changes.
 */
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { HeroModel } from "./hero-model";
import { loadCrown } from "./neon-cantina-signs";
import { clubBanner, clubSign, kioskPlate } from "./founders-club-signs";

export const FOUNDERS_CLUB_URL = "/models/env/founders-club.glb";
/** Longest side in metres: the model is deeper than it is wide (about 9 x 12), so it is fitted by depth. */
export const SPAN = 12;

const FRONT_Z = 4.14;
const SIDE_X = 3.2;

function neon(hex: string, k: number) {
  const m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
  m.color.multiplyScalar(k);
  return m;
}
const GOLD_GLOW = neon("#ffc266", 1.5);
const PINK_GLOW = neon("#ff3fd2", 1.7);
const BRASS = new THREE.MeshStandardMaterial({ color: "#d9a441", metalness: 0.95, roughness: 0.22, envMapIntensity: 1.3 });
const CARPET = new THREE.MeshStandardMaterial({ color: "#3a0a16", roughness: 0.95, metalness: 0, envMapIntensity: 0 });
const VELVET = new THREE.MeshStandardMaterial({ color: "#7a0f1e", roughness: 0.85, metalness: 0 });

/* ------------------------------- light strips ------------------------------- */

type Seg = { a: [number, number, number]; b: [number, number, number]; r?: number; m?: THREE.Material };
/** A glowing tube between two points. */
function Tube({ a, b, r = 0.022, m = GOLD_GLOW }: Seg) {
  const [pos, quat, len] = useMemo(() => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    return [A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), d.length()] as const;
  }, [a, b]);
  return (
    <mesh position={pos} quaternion={quat} material={m}>
      <capsuleGeometry args={[r, len, 4, 8]} />
    </mesh>
  );
}

const F = FRONT_Z + 0.04, S = SIDE_X + 0.04;
const STRIPS: Seg[] = [
  // front door frame (gold-lit, as in the art)
  { a: [-1.84, 0.5, F], b: [-1.84, 3.36, F] },
  { a: [1.52, 0.5, F], b: [1.52, 3.36, F] },
  { a: [-1.84, 3.4, F], b: [1.52, 3.4, F] },
  // side door frame
  { a: [S, 0.5, 0.76], b: [S, 3.32, 0.76] },
  { a: [S, 0.5, -2.48], b: [S, 3.32, -2.48] },
  { a: [S, 3.36, 0.76], b: [S, 3.36, -2.48] },
  // light under each front step
  { a: [-1.8, 0.19, 5.0], b: [1.45, 0.19, 5.0], r: 0.014 },
  { a: [-1.8, 0.31, 4.45], b: [1.45, 0.31, 4.45], r: 0.014 },
  { a: [-1.8, 0.43, 3.81], b: [1.45, 0.43, 3.81], r: 0.014 },
  // and each side step
  { a: [3.74, 0.19, 0.6], b: [3.74, 0.19, -2.3], r: 0.014 },
  { a: [3.27, 0.31, 0.6], b: [3.27, 0.31, -2.3], r: 0.014 },
  // pink neon on the facade's outer pillars
  { a: [-4.12, 0.3, F + 0.05], b: [-4.12, 5.2, F + 0.05], r: 0.03, m: PINK_GLOW },
  { a: [2.72, 2.6, F + 0.02], b: [2.72, 5.1, F + 0.02], r: 0.026, m: PINK_GLOW },
];

/* -------------------------------- chandelier -------------------------------- */

/** Seen through the front doors: tiers of warm crystal lights on brass rings. */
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

/* --------------------------------- rope line --------------------------------- */

/** Gold posts with ball tops and deep red velvet ropes between them, as in the art. */
function RopeLine({ posts, y = 0.03 }: { posts: [number, number][]; y?: number }) {
  const ropes = useMemo(
    () =>
      posts.slice(1).map((p, i) => {
        const a = new THREE.Vector3(posts[i][0], 0.86, posts[i][1]), b = new THREE.Vector3(p[0], 0.86, p[1]);
        const mid = a.clone().add(b).multiplyScalar(0.5);
        mid.y -= 0.24; // the rope's sag
        return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 14, 0.028, 8);
      }),
    [posts],
  );
  useEffect(() => () => ropes.forEach((g) => g.dispose()), [ropes]);
  return (
    <group position={[0, y, 0]}>
      {posts.map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.02, 0]} material={BRASS}>
            <cylinderGeometry args={[0.16, 0.18, 0.04, 20]} />
          </mesh>
          <mesh position={[0, 0.47, 0]} material={BRASS}>
            <cylinderGeometry args={[0.028, 0.028, 0.9, 10]} />
          </mesh>
          <mesh position={[0, 0.95, 0]} material={BRASS}>
            <sphereGeometry args={[0.06, 14, 10]} />
          </mesh>
        </group>
      ))}
      {ropes.map((g, i) => <mesh key={i} geometry={g} material={VELVET} />)}
    </group>
  );
}

/** Queue line to the left of the front steps, and a short one by the side entrance. */
const FRONT_ROPE: [number, number][] = [[-4.3, 6.55], [-3.3, 6.55], [-2.3, 6.55], [-2.15, 5.6]];
const SIDE_ROPE: [number, number][] = [[5.05, 2.6], [5.05, 1.7], [5.05, 0.8]];

/* ---------------------------------- signs ---------------------------------- */

type Maps = { sign: THREE.Texture; banner: THREE.Texture; plate: THREE.Texture };
function useSigns() {
  const [maps, setMaps] = useState<Maps | null>(null);
  useEffect(() => {
    let live = true;
    let made: Maps | null = null;
    Promise.all([loadCrown(), document.fonts.ready]).then(([img]) => {
      if (!live) return;
      made = { sign: clubSign(img), banner: clubBanner(img), plate: kioskPlate(img) };
      setMaps(made);
    });
    return () => {
      live = false;
      if (made) Object.values(made).forEach((t) => t.dispose());
    };
  }, []);
  return maps;
}

/** A lit sign on a facade. `ry` turns it to face its wall's normal. */
function Sign({ at, size, ry = 0, map }: { at: [number, number, number]; size: [number, number]; ry?: number; map: THREE.Texture }) {
  return (
    <mesh position={at} rotation={[0, ry, 0]} renderOrder={2}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} color={[1.2, 1.2, 1.2]} toneMapped={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

/** Cloth banner covering Meshy's blank one; lit by the world, visible from both sides. */
function Banner({ at, size, ry, map }: { at: [number, number, number]; size: [number, number]; ry: number; map: THREE.Texture }) {
  return (
    <mesh position={at} rotation={[0, ry, 0]} renderOrder={2}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={map} roughness={0.9} side={THREE.DoubleSide} emissive="#ffffff" emissiveMap={map} emissiveIntensity={0.35} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

/** Plate wrapped on a round kiosk base, facing `ry`. */
function KioskPlate({ at, radius, ry, map }: { at: [number, number, number]; radius: number; ry: number; map: THREE.Texture }) {
  const arc = 1.25;
  return (
    <mesh position={at} rotation={[0, ry, 0]} renderOrder={2}>
      <cylinderGeometry args={[radius, radius, 0.5, 20, 1, true, -arc / 2, arc]} />
      <meshBasicMaterial map={map} color={[1.1, 1.1, 1.1]} toneMapped={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

export function FoundersClub({ signs = true }: { signs?: boolean }) {
  const loaded = useSigns();
  const m = signs ? loaded : null;
  return (
    <group>
      <HeroModel url={FOUNDERS_CLUB_URL} width={SPAN} span="max" tone={0.8} />
      {STRIPS.map((s, i) => <Tube key={i} {...s} />)}
      {/* Wine-red carpet over Meshy's pale interior floor (step top is y 0.5), kept inside the walls. */}
      <mesh position={[-0.55, 0.53, -0.7]} rotation={[-Math.PI / 2, 0, 0]} material={CARPET}>
        <planeGeometry args={[7.1, 8.8]} />
      </mesh>
      <Chandelier at={[-0.2, 3.25, 1.6]} />
      <Chandelier at={[1.2, 3.0, -1.0]} scale={0.7} />
      <RopeLine posts={FRONT_ROPE} />
      <RopeLine posts={SIDE_ROPE} />
      {m && (
        <>
          <Sign at={[-0.2, 4.33, FRONT_Z + 0.05]} size={[3.3, 1.61]} map={m.sign} />
          <Sign at={[SIDE_X + 0.05, 4.29, -1.04]} size={[2.76, 1.35]} ry={Math.PI / 2} map={m.sign} />
          {/* corner banner hangs diagonally between the two facades; the second is by the side entrance */}
          <Banner at={[3.44, 3.88, 4.29]} size={[0.74, 1.92]} ry={Math.PI / 4} map={m.banner} />
          <Banner at={[3.78, 3.95, -4.28]} size={[0.7, 1.8]} ry={1.08} map={m.banner} />
          <KioskPlate at={[3.1, 0.48, 5.0]} radius={0.52} ry={0} map={m.plate} />
          <KioskPlate at={[3.82, 0.46, -3.0]} radius={0.41} ry={Math.PI / 2} map={m.plate} />
        </>
      )}
      {/* Two real lights only (each costs across the whole world): the warm room behind the doors, and the entrance steps. */}
      <pointLight position={[-0.2, 2.4, 1.4]} color="#ffb766" intensity={30} distance={8} decay={2} />
      <pointLight position={[0.4, 2.2, 5.6]} color="#ffc680" intensity={16} distance={6} decay={2} />
    </group>
  );
}
