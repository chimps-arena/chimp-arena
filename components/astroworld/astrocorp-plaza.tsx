"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { leanTextures, modelFile } from "./texture-budget";
import { groundHeight, type Cover } from "@chimp-arena/shared";
import * as THREE from "three";
import { Html } from "./drei-html";
import { playerPosition } from "./npcs";
import { AstrocorpCompound, COMPOUND_COVERS } from "./astrocorp-compound";

const HQ_URL = "/models/env/astrocorp-hq.glb";
const BEDS = [
  { x: -10.2, z: -4.2, r: 2.15, y: 2.9 }, { x: 10.2, z: -4.2, r: 2.15, y: 2.7 },
  { x: -6.4, z: -10.5, r: 2.2, y: 3.6 }, { x: 6.4, z: -10.5, r: 2.2, y: 3.4 },
  { x: 0, z: -11.7, r: 2.05, y: 0 },
] as const;
const BENCHES = [[-6.6, -13.2, .44], [6.6, -13.2, -.44], [-11.4, .4, Math.PI / 2], [11.4, .4, -Math.PI / 2]] as const;
const MARKERS = [[0, 19, 0], [-3.2, 14.8, .1], [3.2, 14.8, -.1], [-13.4, 2.3, Math.PI / 2], [13.4, 2.3, -Math.PI / 2]] as const;

// Local walking obstacles, not new property layouts or server-side combat cover.
export const HQ_PLAZA_COVERS: Cover[] = [
  ...COMPOUND_COVERS,
  ...BEDS.map(({ x, z, r }): Cover => [x, z, r, 1.4]),
  ...BENCHES.map(([x,z]): Cover => [x,z,1.1,1.2]),
];

export function AstrocorpTower() {
  const { scene } = useGLTF(modelFile(HQ_URL), false, true, leanTextures);
  const body = useMemo(() => scene.clone(true), [scene]);
  const crown = useRef<THREE.Object3D | null>(null);
  useEffect(() => { crown.current = body.getObjectByName("HQ_Crown") ?? body.getObjectByName("HQ Crown") ?? null; }, [body]);
  useFrame((_, dt) => { if (crown.current) crown.current.rotation.y += dt * 0.3; });
  return <group>
    <primitive object={body} />
    <pointLight position={[0, 36, 0]} color="#a855f7" intensity={280} distance={85} />
    {/* One entrance light, not two: every point light costs on every lit surface in the world. */}
    <pointLight position={[0, 3.2, 6.9]} color="#ffdcaa" intensity={18} distance={7.5} />
    <Html position={[0, 6.9, 6.15]} center distanceFactor={22} style={{ pointerEvents: "none" }}>
      <div className="whitespace-nowrap text-center text-sm font-black uppercase tracking-[0.25em] text-amber-200" style={{ textShadow: "0 0 9px #000, 0 0 5px #000" }}>
        Astrocorp HQ
        <div className="text-[9px] font-semibold tracking-widest text-emerald-300">Astroworld Core · Safe zone</div>
      </div>
    </Html>
  </group>;
}

function pathMesh(points: [number, number][], width: number, segments: number) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x,z]) => new THREE.Vector3(x,0,z)));
  const positions: number[] = [], faces: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, p = curve.getPoint(t), d = curve.getTangent(t);
    for (const side of [-1,1]) {
      const x = p.x - d.z * side * width / 2, z = p.z + d.x * side * width / 2;
      positions.push(x, groundHeight(x,z) + .045, z);
    }
    if (i < segments) { const j = 2 * i; faces.push(j,j+1,j+2,j+1,j+3,j+2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions,3));
  g.setIndex(faces); g.computeVertexNormals();
  return g;
}

function Paths() {
  const geometry = useMemo(() => [
    pathMesh([[-1.45,5.45],[-3.2,8.5],[-3.45,12.2],[-2.7,17],[0,20.5]],2.16,24),
    pathMesh([[1.45,5.45],[3.2,8.5],[3.45,12.2],[2.7,17],[0,20.5]],2.16,24),
    pathMesh([[-3.2,8.5],[-8.1,4.3],[-13.6,1.9],[-15.6,-4.8],[-12.9,-10.4],[-7.5,-15.2],[0,-16.3],[7.5,-15.2],[12.9,-10.4],[15.6,-4.8],[13.6,1.9],[8.1,4.3],[3.2,8.5]],2.45,72),
  ], []);
  useEffect(() => () => geometry.forEach((g) => g.dispose()), [geometry]);
  return <>{geometry.map((g, i) => <mesh key={i} geometry={g}><meshStandardMaterial color={i===2?"#53505a":"#615360"} roughness={.94} metalness={.04} side={THREE.DoubleSide} /></mesh>)}</>;
}

function Wayfinding() {
  const mats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  useFrame((_, dt) => {
    const p = playerPosition();
    MARKERS.forEach(([x,z],i) => {
      const near = 1 - THREE.MathUtils.smoothstep(Math.hypot(p.x-x,p.z-z),2.2,6.5);
      for (const m of [mats.current[i*2], mats.current[i*2+1]]) if (m) {
        m.opacity = THREE.MathUtils.damp(m.opacity,.24 + near * .38,5,dt);
      }
    });
  });
  return <>{MARKERS.map(([x,z,yaw],i) => <group key={i} position={[x,.06,z]} rotation={[0,yaw,0]}>
    {[-1,1].map((s,j) => <mesh key={s} position={[s*.13,.003,0]} rotation={[0,s*.65,0]}><boxGeometry args={[.32,.008,.047]} /><meshBasicMaterial color="#e2ba87" toneMapped={false} transparent opacity={.24} depthWrite={false} ref={(m) => { mats.current[i*2+j] = m; }} /></mesh>)}
  </group>)}</>;
}

// Repeat the same low-cost planting forms. The composition and foliage palette are intentionally quiet.
const trunkGeo = new THREE.CylinderGeometry(.095,.15,1,6);
const leafGeo = new THREE.IcosahedronGeometry(1,1);
const plantingColors = ["#426950", "#39765f", "#608c61", "#57735b"];
const plantMats = plantingColors.map(color => new THREE.MeshStandardMaterial({ color, roughness:.94, flatShading:true }));
const trunkMat = new THREE.MeshStandardMaterial({ color:"#574544", roughness:1 });
const benchSlat = new THREE.MeshStandardMaterial({ color:"#80594e", roughness:.91 });
const benchFrame = new THREE.MeshStandardMaterial({ color:"#3c3745", roughness:.82, metalness:.19 });
function Gardens() {
  return <>
    {BEDS.map(({x,z,r,y}, i) => <group key={i} position={[x,0,z]}>
      <mesh position={[0,.13,0]}><cylinderGeometry args={[r,r*1.035,.27,12]} /><meshStandardMaterial color="#504654" metalness={.1} roughness={.91} /></mesh>
      <mesh position={[0,.274,0]}><cylinderGeometry args={[r-.11,r-.11,.025,12]} /><meshStandardMaterial color="#403c3b" roughness={1} /></mesh>
      {Array.from({length:5},(_,j) => {
        const a = (j * 2.399 + i * .9); const q = .57 + j*.19;
        return <mesh key={j} position={[Math.cos(a)*q,.52,Math.sin(a)*q]} scale={[.55,.37+j*.045,.56]} geometry={leafGeo} material={plantMats[(i+j)%4]} />;
      })}
      {y>0 && <>
        <mesh position={[.18,y*.47,0]} scale={[1,y*.94,1]} geometry={trunkGeo} material={trunkMat} />
        {[[-.65,.1,.15],[.61,.2,.22],[.02,.67,-.43]].map(([dx,dy,dz],j) => <mesh key={j} position={[dx,y+dy,dz]} scale={[.97,.83,1.03]} geometry={leafGeo} material={plantMats[(i+j)%4]} />)}
      </>}
    </group>)}
    {BENCHES.map(([x,z,yaw],i) => <group key={i} position={[x,0,z]} rotation={[0,yaw,0]}>
      {[-.64,.64].map(p => <mesh key={p} position={[p,.22,0]} material={benchFrame}><boxGeometry args={[.13,.44,.55]} /></mesh>)}
      <mesh position={[0,.46,0]} material={benchSlat}><boxGeometry args={[1.68,.11,.53]} /></mesh>
      <mesh position={[0,.76,-.22]} material={benchSlat}><boxGeometry args={[1.68,.33,.09]} /></mesh>
    </group>)}
    {/* One warm light between the two garden sides (was one each). */}
    <pointLight position={[0,4.2,-9.5]} color="#ffbb74" intensity={95} distance={22} />
  </>;
}

export function AstrocorpPlaza() {
  return <group>
    <Paths /><Gardens /><Wayfinding />
    <AstrocorpCompound />
  </group>;
}
