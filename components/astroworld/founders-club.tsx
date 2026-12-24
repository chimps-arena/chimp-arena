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
import { clubBanner, clubSign, kioskPlate, tagPoster } from "./founders-club-signs";
import { Banner, BRASS, PINK_GLOW, Sign, Tube, VELVET, type Seg } from "./founders-club-parts";
import { ClubExterior, ClubInterior, ClubRoof, Marquee } from "./founders-club-life";

export const FOUNDERS_CLUB_URL = "/models/env/founders-club.glb";
/** Longest side in metres: the model is deeper than it is wide (about 9 x 12), so it is fitted by depth. */
export const SPAN = 12;

const FRONT_Z = 4.14;
const SIDE_X = 3.2;

/* ------------------------------- light strips ------------------------------- */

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

export type ClubMaps = { sign: THREE.Texture; banner: THREE.Texture; plate: THREE.Texture; posters: THREE.Texture[] };
type Maps = ClubMaps;
function useSigns() {
  const [maps, setMaps] = useState<Maps | null>(null);
  useEffect(() => {
    let live = true;
    let made: Maps | null = null;
    Promise.all([loadCrown(), document.fonts.ready]).then(([img]) => {
      if (!live) return;
      made = { sign: clubSign(img), banner: clubBanner(img), plate: kioskPlate(img), posters: ["MUSIC", "PEOPLE", "CULTURE"].map((w) => tagPoster(img, w)) };
      setMaps(made);
    });
    return () => {
      live = false;
      if (made) [made.sign, made.banner, made.plate, ...made.posters].forEach((t) => t.dispose());
    };
  }, []);
  return maps;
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
      <RopeLine posts={FRONT_ROPE} />
      <RopeLine posts={SIDE_ROPE} />
      {/* What makes it whole and alive: furnished room, dressed side and back walls, moving lights. */}
      <ClubInterior />
      <ClubRoof />
      <Marquee at={[-0.2, 4.33, FRONT_Z + 0.07]} size={[3.5, 1.8]} />
      <Marquee at={[SIDE_X + 0.07, 4.29, -1.04]} size={[2.96, 1.55]} ry={Math.PI / 2} />
      {m && (
        <>
          <Sign at={[-0.2, 4.33, FRONT_Z + 0.05]} size={[3.3, 1.61]} map={m.sign} />
          <Sign at={[SIDE_X + 0.05, 4.29, -1.04]} size={[2.76, 1.35]} ry={Math.PI / 2} map={m.sign} />
          {/* corner banner hangs diagonally between the two facades; the second is by the side entrance */}
          <Banner at={[3.44, 3.88, 4.29]} size={[0.74, 1.92]} ry={Math.PI / 4} map={m.banner} />
          <Banner at={[3.78, 3.95, -4.28]} size={[0.7, 1.8]} ry={1.08} map={m.banner} />
          <KioskPlate at={[3.1, 0.48, 5.0]} radius={0.52} ry={0} map={m.plate} />
          <KioskPlate at={[3.82, 0.46, -3.0]} radius={0.41} ry={Math.PI / 2} map={m.plate} />
          <ClubExterior maps={m} />
        </>
      )}
      {/* Two real lights only (each costs across the whole world): the warm room behind the doors, and the entrance steps. */}
      <pointLight position={[-0.2, 2.4, 1.4]} color="#ffb766" intensity={30} distance={8} decay={2} />
      <pointLight position={[0.4, 2.2, 5.6]} color="#ffc680" intensity={16} distance={6} decay={2} />
    </group>
  );
}
