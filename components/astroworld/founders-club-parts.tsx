"use client";

/** Shared materials and small parts for Founders Club II (founders-club.tsx, founders-club-life.tsx). */
import { useMemo } from "react";
import * as THREE from "three";

/** A material brighter than white, so the bloom pass makes it glow (threshold 1.0). */
export function neon(hex: string, k: number) {
  const m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
  m.color.multiplyScalar(k);
  return m;
}
export const GOLD_GLOW = neon("#ffc266", 1.5);
export const PINK_GLOW = neon("#ff3fd2", 1.7);
export const BRASS = new THREE.MeshStandardMaterial({ color: "#d9a441", metalness: 0.95, roughness: 0.22, envMapIntensity: 1.3 });
export const VELVET = new THREE.MeshStandardMaterial({ color: "#7a0f1e", roughness: 0.85, metalness: 0 });
export const CARPET = new THREE.MeshStandardMaterial({ color: "#3a0a16", roughness: 0.95, metalness: 0, envMapIntensity: 0 });
export const LACQUER = new THREE.MeshPhysicalMaterial({ color: "#0c090f", roughness: 0.4, specularIntensity: 0.2, envMapIntensity: 0.08 });

export type Seg = { a: [number, number, number]; b: [number, number, number]; r?: number; m?: THREE.Material };
/** A glowing tube between two points. */
export function Tube({ a, b, r = 0.022, m = GOLD_GLOW }: Seg) {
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

/** A lit sign on a wall. `ry` turns it to face the wall's normal. */
export function Sign({ at, size, ry = 0, map, glow = 1.2 }: { at: [number, number, number]; size: [number, number]; ry?: number; map: THREE.Texture; glow?: number }) {
  return (
    <mesh position={at} rotation={[0, ry, 0]} renderOrder={2}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} color={[glow, glow, glow]} toneMapped={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

/** Cloth banner; lit by the world, visible from both sides. */
export function Banner({ at, size, ry, map }: { at: [number, number, number]; size: [number, number]; ry: number; map: THREE.Texture }) {
  return (
    <mesh position={at} rotation={[0, ry, 0]} renderOrder={2}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={map} roughness={0.9} side={THREE.DoubleSide} emissive="#ffffff" emissiveMap={map} emissiveIntensity={0.35} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}
