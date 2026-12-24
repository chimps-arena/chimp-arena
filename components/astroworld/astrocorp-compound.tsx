"use client";

import { Suspense, useMemo } from "react";
import type { Cover } from "@chimp-arena/shared";
import * as THREE from "three";
import { Html } from "./drei-html";
import { ItemPedestal, type ItemId } from "./items";
import { VehicleModel, type RoverId } from "./vehicles";

/**
 * Rover display bays, glass item cases, the crystal planter and entrance bollards,
 * laid out after the approved "classic v3" compound concept.
 */
type Bay = { x: number; z: number; yaw: number; rover: RoverId; roverYaw: number; item: ItemId; name: string; accent: string };
export const BAYS: Bay[] = [
  { x: -11, z: 9.6, yaw: .2, rover: "rover-aurora", roverYaw: Math.PI / 2, item: "crystal-cut", name: "Aurora", accent: "#a978d6" },
  { x: 11, z: 9.6, yaw: -.2, rover: "rover-terra-explorer", roverYaw: -Math.PI / 2, item: "bar-gold", name: "Terra Explorer", accent: "#e0a64f" },
];
const W = 7, D = 4.6, H = 3.1, CASE_Z = 5.3;
const BOLLARDS = [[-4.7, 16], [4.7, 16], [-4.05, 19.4], [4.05, 19.4]] as const;
const CRYSTAL = { x: 0, z: 11, inner: 1.35, outer: 2 };

const toWorld = (b: Bay, lx: number, lz: number): [number, number] => [
  b.x + Math.cos(b.yaw) * lx + Math.sin(b.yaw) * lz,
  b.z - Math.sin(b.yaw) * lx + Math.cos(b.yaw) * lz,
];

export const COMPOUND_COVERS: Cover[] = [
  ...BAYS.flatMap((b): Cover[] => [
    ...[-2.4, 0, 2.4].map((lx): Cover => [...toWorld(b, lx, -D / 2 - .55), 1, H]),
    ...[-1.3, 1.3].map((lx): Cover => [...toWorld(b, lx, .1), 1.5, 1.8]),
    ...[-1, 1].map((s): Cover => [...toWorld(b, s * (W / 2 - .05), D / 2 - .05), .25, H]),
    [...toWorld(b, 0, CASE_Z), .85, 1.6],
  ]),
  [CRYSTAL.x, CRYSTAL.z, CRYSTAL.outer, .6],
  ...BOLLARDS.map(([x, z]): Cover => [x, z, .2, .9]),
];

const frame = new THREE.MeshStandardMaterial({ color: "#2f2b37", roughness: .7, metalness: .45 });
const panel = new THREE.MeshStandardMaterial({ color: "#3a3542", roughness: .85, metalness: .2 });
const pad = new THREE.MeshStandardMaterial({ color: "#46404c", roughness: .9, metalness: .1 });
const gold = new THREE.MeshStandardMaterial({ color: "#c99a4f", emissive: "#f0a840", emissiveIntensity: .9, roughness: .45, metalness: .6 });
const glass = new THREE.MeshStandardMaterial({ color: "#d6dcff", transparent: true, opacity: .13, roughness: .05, metalness: 0, depthWrite: false });
const bayStrip = (() => { const m = new THREE.MeshBasicMaterial({ color: "#ffd29a", toneMapped: false }); m.color.multiplyScalar(1.5); return m; })();
const soil = new THREE.MeshStandardMaterial({ color: "#2f2a2b", roughness: 1 });
const leaf = new THREE.MeshStandardMaterial({ color: "#3f7356", roughness: .92, flatShading: true });
const bloom = new THREE.MeshStandardMaterial({ color: "#9b6bd6", emissive: "#6a3aa8", emissiveIntensity: .35, roughness: .8, flatShading: true });

function Plaque({ text, accent }: { text: string; accent: string }) {
  return <group position={[0, 0, .95]}>
    <mesh position={[0, .2, 0]} material={frame}><boxGeometry args={[1.7, .4, .3]} /></mesh>
    <mesh position={[0, .41, .02]} material={gold}><boxGeometry args={[1.72, .02, .32]} /></mesh>
    <Html position={[0, .22, .16]} center transform distanceFactor={3.2} style={{ pointerEvents: "none" }}>
      <div style={{ font: "800 15px/1 system-ui, sans-serif", letterSpacing: ".18em", color: "#f3dfb8", textShadow: `0 0 6px ${accent}`, whiteSpace: "nowrap" }}>{text.toUpperCase()}</div>
    </Html>
  </group>;
}

function ItemCase({ item, name, accent }: { item: ItemId; name: string; accent: string }) {
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1.3, 1.25, 1.3)), []);
  return <group>
    <group scale={.78}><ItemPedestal id={item} size={.75} label={false} /></group>
    <group position={[0, 1.36, 0]}>
      <mesh material={glass}><boxGeometry args={[1.3, 1.25, 1.3]} /></mesh>
      <lineSegments geometry={edges}><lineBasicMaterial color="#e8b86a" transparent opacity={.75} /></lineSegments>
    </group>
    <Plaque text={name} accent={accent} />
  </group>;
}

function DisplayBay({ b }: { b: Bay }) {
  const outline: [number, number, number, number][] = [
    [0, -D / 2 + .3, W - .6, .05], [0, D / 2 - .3, W - .6, .05],
    [-(W / 2 - .3), 0, .05, D - .6], [W / 2 - .3, 0, .05, D - .6],
  ];
  return <group position={[b.x, 0, b.z]} rotation={[0, b.yaw, 0]}>
    <mesh position={[0, .04, 0]} material={pad}><boxGeometry args={[W, .08, D]} /></mesh>
    {outline.map(([x, z, w, d], i) => <mesh key={i} position={[x, .085, z]} material={gold}><boxGeometry args={[w, .012, d]} /></mesh>)}
    {/* back wall with two dim status screens */}
    <mesh position={[0, H / 2, -D / 2 - .1]} material={panel}><boxGeometry args={[W, H, .22]} /></mesh>
    {[-1, 1].map((s) => <group key={s} position={[s * 2.35, 1.75, -D / 2 + .02]}>
      <mesh material={frame}><boxGeometry args={[1.3, .85, .05]} /></mesh>
      <mesh position={[0, 0, .03]}><planeGeometry args={[1.16, .7]} /><meshBasicMaterial color={s < 0 ? b.accent : "#7aa6c8"} transparent opacity={.55} toneMapped={false} /></mesh>
    </group>)}
    {/* slim roof on two front posts, gold fascia toward the plaza */}
    <mesh position={[0, H + .08, .1]} material={frame}><boxGeometry args={[W + .4, .16, D + .4]} /></mesh>
    <mesh position={[0, H + .08, D / 2 + .31]} material={gold}><boxGeometry args={[W + .4, .05, .02]} /></mesh>
    {[-1, 1].map((s) => <mesh key={s} position={[s * (W / 2 - .05), H / 2, D / 2 - .05]} material={frame}><boxGeometry args={[.14, H, .14]} /></mesh>)}
    {/* Warm strip under the roof: glows through the bloom pass, no real light needed. */}
    <mesh position={[0, H - .02, .6]} material={bayStrip}><boxGeometry args={[W - 1.2, .03, .12]} /></mesh>
    <group position={[0, .085, .1]} rotation={[0, b.roverYaw, 0]}><Suspense fallback={null}><VehicleModel id={b.rover} /></Suspense></group>
    <group position={[0, 0, CASE_Z]}><ItemCase item={b.item} name={b.name} accent={b.accent} /></group>
  </group>;
}

function CrystalPlanter() {
  const clumps = useMemo(() => Array.from({ length: 22 }, (_, i) => {
    const a = i / 22 * Math.PI * 2 + (i % 3) * .07, r = (CRYSTAL.inner + CRYSTAL.outer) / 2 + ((i * 37) % 7 - 3) * .03;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, s: .17 + (i % 4) * .03, flower: i % 3 === 0 };
  }), []);
  return <group position={[CRYSTAL.x, 0, CRYSTAL.z]}>
    <mesh position={[0, .15, 0]} material={frame}><cylinderGeometry args={[CRYSTAL.outer, CRYSTAL.outer + .04, .3, 40, 1, true]} /></mesh>
    <mesh position={[0, .15, 0]} material={frame}><cylinderGeometry args={[CRYSTAL.inner, CRYSTAL.inner, .3, 40, 1, true]} /></mesh>
    <mesh position={[0, .3, 0]} rotation={[-Math.PI / 2, 0, 0]} material={gold}><ringGeometry args={[CRYSTAL.outer - .05, CRYSTAL.outer, 64]} /></mesh>
    <mesh position={[0, .26, 0]} rotation={[-Math.PI / 2, 0, 0]} material={soil}><ringGeometry args={[CRYSTAL.inner, CRYSTAL.outer, 48]} /></mesh>
    {clumps.map((c, i) => <mesh key={i} position={[c.x, .3 + c.s * .5, c.z]} scale={[c.s * 1.3, c.s, c.s * 1.3]} material={c.flower ? bloom : leaf}><icosahedronGeometry args={[1, 0]} /></mesh>)}
  </group>;
}

function Bollard({ x, z }: { x: number; z: number }) {
  return <group position={[x, 0, z]}>
    <mesh position={[0, .42, 0]} material={frame}><cylinderGeometry args={[.11, .13, .84, 10]} /></mesh>
    <mesh position={[0, .7, 0]}><cylinderGeometry args={[.115, .115, .16, 10]} /><meshBasicMaterial color="#ffc27a" toneMapped={false} /></mesh>
    <mesh position={[0, .87, 0]} material={frame}><cylinderGeometry args={[.14, .12, .06, 10]} /></mesh>
  </group>;
}

export function AstrocorpCompound() {
  return <group>
    {BAYS.map((b) => <DisplayBay key={b.rover} b={b} />)}
    <CrystalPlanter />
    {BOLLARDS.map(([x, z], i) => <Bollard key={i} x={x} z={z} />)}
  </group>;
}
