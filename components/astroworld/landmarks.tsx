"use client";

/**
 * The wild landmarks (shared/src/landmarks.ts): the Starliner Wreck in Old
 * Strike Crater, the Grey Expanse Survey Station and the Crystal Garden in
 * Deep Basin. Each has a coloured beam into the sky so you can steer by it
 * from anywhere, and a name plate when you walk up.
 *
 * No real lights (they'd recompile every material in the world): the glow is
 * the bloom pass on toneMapped={false} colours above 1 plus additive sprites.
 */

import { Suspense, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CRYSTALS, groundHeight, LANDMARKS, WRECK, type Landmark } from "@chimp-arena/shared";
import { EnvModel, preloadEnv } from "./env-models";
import { NearLabel } from "./items";
import { VehicleModel } from "./vehicles";
import { ModelErrorBoundary } from "./model-error-boundary";
import { Nearby } from "./nearby";
import { quality } from "./quality";

/* ------------------------------ shared bits ------------------------------ */

let softDot: THREE.Texture | null = null;
function soft() {
  if (softDot) return softDot;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.4, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  softDot = new THREE.CanvasTexture(c);
  return softDot;
}

const beamVert = /* glsl */ `
  varying float vH;
  void main() { vH = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const beamFrag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying float vH;
  void main() {
    // Bright at the foot, fading up into the sky, with a slow pulse running up it.
    float fade = pow(1.0 - vH, 1.6);
    float pulse = 0.75 + 0.25 * sin(vH * 40.0 - uTime * 2.0);
    gl_FragColor = vec4(uColor * 1.6, fade * pulse * 0.55);
  }
`;

const BEAM_H = 420;
const beamGeo = new THREE.CylinderGeometry(2.2, 0.9, BEAM_H, 16, 1, true);
beamGeo.translate(0, BEAM_H / 2, 0);

/** The sky beam: visible from across the world, so you can steer toward it. */
function Beam({ color }: { color: string }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 } },
        vertexShader: beamVert,
        fragmentShader: beamFrag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        fog: false,
      }),
    [color],
  );
  useFrame(({ clock }) => tickBeam(mat, clock.elapsedTime));
  return <mesh geometry={beamGeo} material={mat} frustumCulled={false} />;
}

function tickBeam(m: THREE.ShaderMaterial, t: number) {
  m.uniforms.uTime.value = t;
}

/** A light that blinks like an aircraft warning lamp. */
function Blinker({ color, y, period = 1.4, size = 2.2 }: { color: string; y: number; period?: number; size?: number }) {
  const mat = useMemo(() => {
    const m = new THREE.SpriteMaterial({ map: soft(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    m.color.multiplyScalar(2);
    return m;
  }, [color]);
  useFrame(({ clock }) => blink(mat, clock.elapsedTime, period));
  return <sprite material={mat} position={[0, y, 0]} scale={[size, size, size]} />;
}

function blink(m: THREE.SpriteMaterial, t: number, period: number) {
  m.opacity = (t % period) / period < 0.22 ? 1 : 0.08;
}

/* ------------------------------ the wreck ------------------------------ */

const SMOKE = 16;

/** Smoke rising from the broken hull, drifting with the wind. */
function Smoke({ at }: { at: [number, number, number] }) {
  const group = useRef<THREE.Group>(null);
  const sprites = useMemo(
    () =>
      Array.from({ length: SMOKE }, (_, i) => {
        const m = new THREE.SpriteMaterial({ map: soft(), color: "#2e2a33", transparent: true, depthWrite: false, opacity: 0.7 });
        const s = new THREE.Sprite(m);
        s.userData.phase = i / SMOKE;
        return s;
      }),
    [],
  );
  useFrame(({ clock }) => driftSmoke(sprites, clock.elapsedTime));
  return (
    <group ref={group} position={at}>
      {sprites.map((s, i) => (
        <primitive key={i} object={s} />
      ))}
    </group>
  );
}

function driftSmoke(sprites: THREE.Sprite[], t: number) {
  for (const s of sprites) {
    const l = (t * 0.06 + (s.userData.phase as number)) % 1;
    s.position.set(l * 14 + Math.sin(l * 9 + (s.userData.phase as number) * 20) * 2, l * 38, l * 6);
    s.scale.setScalar(6 + l * 22);
    (s.material as THREE.SpriteMaterial).opacity = 0.8 * (1 - l) * Math.min(1, l * 8);
  }
}

function Wreck() {
  return (
    <group rotation={[0, WRECK.heading, 0]}>
      {/* Nose dug into the crater floor, rolled onto one side, sunk a few metres. */}
      <group position={[0, -3.2, 0]} rotation={[WRECK.tilt, 0, WRECK.roll]}>
        <Suspense fallback={null}>
          <VehicleModel id="ship-starliner" length={WRECK.length} />
        </Suspense>
      </group>
      {/* a torn-up furrow of rock where it ploughed in */}
      <mesh position={[0, 0.2, WRECK.length * 0.42]} rotation={[-Math.PI / 2, 0, 0]} scale={[16, 22, 1]}>
        <circleGeometry args={[1, 20]} />
        <meshStandardMaterial color="#2a1c1a" roughness={1} />
      </mesh>
      <Smoke at={[2, 6, -WRECK.length * 0.12]} />
      <Smoke at={[-3, 4, WRECK.length * 0.2]} />
      {/* red warning lamp on the tail fin */}
      <group position={[0, 0, -WRECK.length * 0.42]}>
        <Blinker color="#ff3030" y={17} period={1.2} size={3} />
      </group>
      {/* fires flickering in the breach */}
      <Fire at={[1.5, 3, -WRECK.length * 0.1]} />
      <Fire at={[-2, 2, WRECK.length * 0.18]} />
    </group>
  );
}

function Fire({ at }: { at: [number, number, number] }) {
  const mat = useMemo(() => {
    const m = new THREE.SpriteMaterial({ map: soft(), color: "#ff7a1a", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    m.color.multiplyScalar(2.2);
    return m;
  }, []);
  const sprite = useRef<THREE.Sprite>(null);
  useFrame(({ clock }) => flicker(sprite.current, mat, clock.elapsedTime + at[2]));
  return <sprite ref={sprite} material={mat} position={at} scale={[4, 4, 4]} />;
}

function flicker(s: THREE.Sprite | null, m: THREE.SpriteMaterial, t: number) {
  if (!s) return;
  const f = 0.7 + 0.2 * Math.sin(t * 13) + 0.1 * Math.sin(t * 29 + 1.7);
  m.opacity = f;
  s.scale.set(3.5 + f * 1.5, 4 + f * 2.5, 1);
}

/* ------------------------------ survey station ------------------------------ */

function SurveyStation() {
  // All five asked for together. Left to the models themselves they arrive one after another:
  // each waits for the one before it in this list, and the last was still on its way when
  // everything else in the Core had landed.
  preloadEnv(["outpost", "tall-comms-tower", "cargo-box", "fuel-tank-3", "solar-panel-1"]);
  return (
    <group rotation={[0, 0.5, 0]}>
      <EnvModel id="outpost" size={11} />
      <group position={[7, 0, -4]}>
        <EnvModel id="tall-comms-tower" fit="height" size={26} />
        <Blinker color="#ffb020" y={26.5} period={2} size={3} />
      </group>
      <group position={[-6.5, 0, 3]} rotation={[0, 0.7, 0]}>
        <EnvModel id="cargo-box" size={5} />
      </group>
      <group position={[-5, 0, -5.5]}>
        <EnvModel id="fuel-tank-3" fit="height" size={5} />
      </group>
      <group position={[3.5, 0, 6.5]} rotation={[0, -0.4, 0]}>
        <EnvModel id="solar-panel-1" size={4} />
      </group>
    </group>
  );
}

/* ------------------------------ crystal garden ------------------------------ */

let crystalGeo: THREE.BufferGeometry | null = null;
/** All the clusters merged into one geometry: one draw call for the whole garden. */
function crystals() {
  if (crystalGeo) return crystalGeo;
  const parts: THREE.BufferGeometry[] = [];
  CRYSTALS.forEach(([x, z, h, lean], i) => {
    const r = h * 0.16;
    // Hexagonal prism with a pointed tip, leaning outward, sunk into the ground.
    const body = new THREE.CylinderGeometry(r, r * 1.08, h * 0.78, 6);
    body.translate(0, h * 0.39, 0);
    const tip = new THREE.ConeGeometry(r, h * 0.22, 6);
    tip.translate(0, h * 0.78 + h * 0.11, 0);
    const one = mergeGeometries([body.toNonIndexed(), tip.toNonIndexed()])!;
    one.rotateY(i * 1.7);
    one.rotateZ(lean);
    one.translate(x, -1.2, z);
    parts.push(one);
  });
  crystalGeo = mergeGeometries(parts)!;
  crystalGeo.computeVertexNormals();
  return crystalGeo;
}

const CRYSTAL_MAT = new THREE.MeshStandardMaterial({
  color: "#7feaff",
  emissive: "#18c8ff",
  emissiveIntensity: 1.6,
  roughness: 0.15,
  metalness: 0.1,
  flatShading: true,
  transparent: true,
  opacity: 0.92,
  toneMapped: false,
});

function CrystalGarden() {
  const geo = crystals();
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ map: soft(), color: "#22b8ff", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.6 }), []);
  return (
    <group>
      <mesh geometry={geo} material={CRYSTAL_MAT} />
      {/* blue light spilling across the basin floor */}
      <mesh material={glow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.3, 0]} scale={[70, 70, 1]}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}

/* ------------------------------ all of them ------------------------------ */

function LandmarkSite({ l }: { l: Landmark }) {
  // Sit on the lowest ground under the footprint so nothing floats on a slope.
  const y = useMemo(() => {
    let low = groundHeight(l.x, l.z);
    for (let a = 0; a < 8; a++) low = Math.min(low, groundHeight(l.x + Math.sin(a) * 6, l.z + Math.cos(a) * 6));
    return low;
  }, [l.x, l.z]);
  return (
    <group position={[l.x, y, l.z]}>
      {/* the beam marks the place from anywhere; what stands there is built once it is within the fog */}
      <Nearby within={quality().fog[1]}>
        <ModelErrorBoundary fallback={null} what={`landmark (${l.id})`}>
          {l.id === "wreck" ? <Wreck /> : l.id === "survey" ? <SurveyStation /> : <CrystalGarden />}
        </ModelErrorBoundary>
      </Nearby>
      <Beam color={l.beam} />
      <NearLabel title={l.name} sub={l.blurb} color={l.beam} y={l.id === "survey" ? 12 : l.id === "wreck" ? 20 : 25} within={60} />
    </group>
  );
}

export function WildLandmarks() {
  return (
    <>
      {LANDMARKS.map((l) => (
        <LandmarkSite key={l.id} l={l} />
      ))}
    </>
  );
}
