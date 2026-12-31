"use client";

/**
 * The team's environment models (public/models/env/, optimized from the
 * "Environment Assets" delivery by scripts/optimize-models.mjs) and the
 * companion pets (public/models/pets/).
 *
 * The deliveries come normalized to a ~1 unit box, so every use states the
 * real-world size it should be: `fit: "width"` scales the larger footprint
 * side to `size` metres, `fit: "height"` scales the height (towers).
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { leanTextures, modelFile } from "./texture-budget";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { ModelErrorBoundary } from "./model-error-boundary";

export type EnvId =
  | "armory"
  | "automated-drilling"
  | "basic-comms-tower"
  | "bunker"
  | "cargo-box"
  | "chimp-stand"
  | "dome"
  | "field"
  | "foundry"
  | "founders-club"
  | "fuel-tank-1"
  | "fuel-tank-2"
  | "fuel-tank-3"
  | "fuel-tank-4"
  | "fuel-tank-5"
  | "greenhouse"
  | "hangar"
  | "lab"
  | "loft-l09"
  | "observatory"
  | "outpost"
  | "quarry"
  | "rock-armory-front"
  | "scrapheap"
  | "ship-docking-stand"
  | "tall-comms-tower"
  | "solar-panel-1"
  | "solar-panel-2"
  | "vault"
  | "yard";

export const ENV_IDS: EnvId[] = [
  "armory",
  "rock-armory-front",
  "automated-drilling",
  "bunker",
  "outpost",
  "hangar",
  "greenhouse",
  "ship-docking-stand",
  "chimp-stand",
  "cargo-box",
  "basic-comms-tower",
  "tall-comms-tower",
  "fuel-tank-1",
  "fuel-tank-2",
  "fuel-tank-3",
  "fuel-tank-4",
  "fuel-tank-5",
  "solar-panel-1",
  "solar-panel-2",
  "vault",
  // Made with Meshy from each type's own NFT painting (scripts/meshy-build.mjs <type> --art), 2026-12-25.
  "dome",
  "observatory",
  "yard",
  "field",
  // Made with Meshy from the written briefs in docs/meshy-prompts.md (no NFT painting for these), 2026-12-26.
  "quarry",
  "scrapheap",
  "lab",
  // The models of two Core hero builds, also worn plain by the other lot of their type.
  "loft-l09",
  "founders-club",
];

export type PetId = "astrodog" | "astrokitty";

const envUrl = (id: EnvId) => `/models/env/${id}.glb`;
const petUrl = (id: PetId) => `/models/pets/${id}.glb`;

export type Fit = "width" | "height";

/** Clone a loaded scene, scale it to `size` metres along `fit`, feet on y=0, centred. */
function fitted(scene: THREE.Object3D, fit: Fit, size: number) {
  const s = scene.clone(true);
  const box = new THREE.Box3().setFromObject(s);
  const d = box.getSize(new THREE.Vector3());
  const k = size / Math.max(fit === "height" ? d.y : Math.max(d.x, d.z), 1e-6);
  s.scale.setScalar(k);
  const c = box.getCenter(new THREE.Vector3());
  s.position.set(-c.x * k, -box.min.y * k, -c.z * k);
  return s;
}

/**
 * A team building model. Not self-protecting on purpose: on a property lot a
 * failure should reach the lot's boundary (buildings.tsx), which swaps in the
 * whole code-built stand-in. Elsewhere, wrap it in a ModelErrorBoundary.
 */
export function EnvModel({ id, fit = "width", size }: { id: EnvId; fit?: Fit; size: number }) {
  // Meshopt-compressed: decoded locally, no third-party decoder download.
  const gltf = useGLTF(modelFile(envUrl(id)), false, true, leanTextures);
  const model = useMemo(() => fitted(gltf.scene, fit, size), [gltf.scene, fit, size]);
  return id === "foundry" ? <FoundryModel model={model} /> : <primitive object={model} />;
}

/** Animate only the GLB's dedicated molten material. Rock, steel and rim stay unchanged. */
function FoundryModel({ model }: { model: THREE.Object3D }) {
  const time = useRef({ value: 0 });
  useFrame(({ clock }) => { time.current.value = clock.elapsedTime % 120; });

  useLayoutEffect(() => {
    const uniform = time.current;
    const clones = new Map<THREE.Material, THREE.Material>();
    function animate(material: THREE.Material) {
      if (!(material instanceof THREE.MeshStandardMaterial) || material.name !== "Molten ore") return material;
      const cached = clones.get(material);
      if (cached) return cached;
      const molten = material.clone();
      molten.onBeforeCompile = (shader) => {
        shader.uniforms.foundryMoltenTime = uniform;
        shader.vertexShader = shader.vertexShader.replace("#include <common>", `
          #include <common>
          varying vec3 foundryMoltenPosition;
        `).replace("#include <begin_vertex>", `
          #include <begin_vertex>
          foundryMoltenPosition = position;
        `);
        shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `
          #include <common>
          varying vec3 foundryMoltenPosition;
          uniform float foundryMoltenTime;
        `).replace("#include <emissivemap_fragment>", `
          #include <emissivemap_fragment>
          // Coordinates are in the original GLB mesh, before placement and lot rotation.
          vec3 p = foundryMoltenPosition;
          float t = foundryMoltenTime;
          float alongFlow = -p.y * 210.0 + p.z * 65.0;
          float lanes = sin(p.x * 155.0 + p.y * 20.0) * 0.5 + 0.5;
          float streak = pow(0.5 + 0.5 * sin(alongFlow + sin(p.x * 126.0) * 1.5 - t * 12.5663706), 3.0);
          float fine = 0.5 + 0.5 * sin(alongFlow * 1.63 + p.x * 176.0 - t * 18.8495559);
          float stream = 0.12 + streak * mix(0.19, 0.47, lanes) + 0.06 * fine;
          float poolRadius = length(p.xz - vec2(0.031, 0.304));
          float ripples = 0.5 + 0.5 * sin(poolRadius * 260.0 - t * 12.5663706);
          float pool = 0.14 + 0.21 * ripples * ripples;
          float falling = smoothstep(-0.381, -0.369, p.y);
          totalEmissiveRadiance += vec3(1.0, 0.27, 0.025) * mix(pool, stream, falling);
        `);
      };
      molten.customProgramCacheKey = () => "foundry-molten-flow-v1";
      clones.set(material, molten);
      return molten;
    }

    const restored: { mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }[] = [];
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const original = object.material;
      const next = Array.isArray(original) ? original.map(animate) : animate(original);
      const changed = Array.isArray(original) && Array.isArray(next)
        ? original.some((material, i) => material !== next[i])
        : original !== next;
      if (!changed) return;
      restored.push({ mesh: object, material: original });
      object.material = next;
    });
    return () => {
      for (const { mesh, material } of restored) mesh.material = material;
      for (const clone of clones.values()) clone.dispose();
    };
  }, [model]);

  return <primitive object={model} />;
}

export function preloadEnv(ids: EnvId[]) {
  for (const id of ids) useGLTF.preload(modelFile(envUrl(id)), false, true, leanTextures);
}

/* ------------------------------ pets ------------------------------ */

/**
 * A companion pet that goes round a small loop near its spot: it walks, stops to look about
 * (the dog wags its tail), walks on, breaks into a run, rests. The models have real animal
 * skeletons and clips (rigged and animated with Meshy: scripts/meshy-animate.mjs), and the
 * walk and run are played at the speed the pet is really covering ground, so its paws grip.
 * A pet model without clips still gets the old bob and sway.
 */
/** A pet; if its model fails to download it is left out instead of crashing the game. */
export function Pet(props: { id: PetId; size: number; radius?: number; speed?: number; phase?: number }) {
  return (
    <ModelErrorBoundary fallback={null} what={`pet model (${props.id})`}>
      <PetInner {...props} />
    </ModelErrorBoundary>
  );
}

type PetMove = "idle" | "wag" | "walk" | "run";
/** A pet's day, over and over: seconds, and what it does with them. */
const PET_DAY: [number, PetMove][] = [
  [9, "walk"],
  [4, "wag"],
  [6, "walk"],
  [2.5, "run"],
  [4.5, "idle"],
];
const PET_DAY_S = PET_DAY.reduce((n, [s]) => n + s, 0);
/** How much faster than its walk a pet goes round its loop when it runs. */
const PET_RUN = 2.6;
/** Ground each pet's clips cover at their own speed: metres a second per metre of the pet's height (measured on the models). */
const PET_PACE: Record<PetId, { walk: number; run: number }> = {
  astrodog: { walk: 1.0, run: 5.8 },
  astrokitty: { walk: 0.76, run: 2.6 },
};
const PET_CLIPS: Record<PetMove, string> = { idle: "Idle", wag: "Wag_Tail", walk: "Walk", run: "Run" };

interface PetRuntime {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  acts: Partial<Record<PetMove, THREE.AnimationAction>>;
  now: PetMove | null;
  /** How far round its loop it is, and how fast it is going round (0 resting, 1 walking, PET_RUN running; eased). */
  u: number;
  rate: number;
}

/** One pet's own copy of the model, `size` metres tall, paws on y = 0, with its clips ready. */
function makePet(scene: THREE.Object3D, clips: THREE.AnimationClip[], size: number): PetRuntime {
  const rigged = clips.length > 0;
  if (!rigged) return { model: fitted(scene, "height", size), mixer: null, acts: {}, now: null, u: 0, rate: 0 };
  // A skinned model's size is its skeleton's pose, not its raw mesh (which sits at 1/100 under the bones).
  const model = cloneSkinned(scene);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const k = size / Math.max(box.max.y - box.min.y, 1e-6);
  const c = box.getCenter(new THREE.Vector3());
  model.scale.setScalar(k);
  model.position.set(-c.x * k, -box.min.y * k, -c.z * k);
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; // skinned bounds lag behind the animation
  });
  const mixer = new THREE.AnimationMixer(model);
  const acts: PetRuntime["acts"] = {};
  for (const move of Object.keys(PET_CLIPS) as PetMove[]) {
    const clip = clips.find((a) => a.name === PET_CLIPS[move]);
    if (clip) acts[move] = mixer.clipAction(clip);
  }
  return { model, mixer, acts, now: null, u: 0, rate: 0 };
}

function PetInner({ id, size, radius = 2.5, speed = 0.35, phase = 0 }: { id: PetId; size: number; radius?: number; speed?: number; phase?: number }) {
  const gltf = useGLTF(modelFile(petUrl(id)), false, true, leanTextures);
  const pet = useMemo(() => makePet(gltf.scene, gltf.animations, size), [gltf.scene, gltf.animations, size]);
  const body = useRef<THREE.Group>(null);
  useEffect(() => () => void pet.mixer?.stopAllAction(), [pet]);
  useFrame(({ clock }, dt) => tickPet(body.current, pet, id, clock.elapsedTime, Math.min(dt, 0.1), speed, phase, radius, size));
  return (
    <group ref={body}>
      <primitive object={pet.model} />
    </group>
  );
}

/** Frame step for a pet (outside the component: it mutates three.js objects). */
function tickPet(g: THREE.Group | null, pet: PetRuntime, id: PetId, time: number, dt: number, speed: number, phase: number, radius: number, size: number) {
  if (!g) return;
  if (!pet.mixer) {
    // No skeleton: a lazy figure-eight, facing the way it's going, with a trotting bob.
    const t = time * speed + phase;
    g.position.set(Math.sin(t) * radius, Math.abs(Math.sin(t * 14)) * 0.05 * size, Math.sin(t * 2) * radius * 0.5);
    g.rotation.set(0, Math.atan2(Math.cos(t) * radius, Math.cos(t * 2) * radius), Math.sin(t * 14) * 0.04);
    return;
  }
  // Where it is in its day.
  let at = (time + phase * 7) % PET_DAY_S;
  let doing: PetMove = "idle";
  for (const [s, what] of PET_DAY) {
    if (at < s) {
      doing = what;
      break;
    }
    at -= s;
  }
  const want = doing === "run" ? PET_RUN : doing === "walk" ? 1 : 0;
  pet.rate += (want - pet.rate) * (1 - Math.exp(-4 * dt));
  pet.u += pet.rate * speed * dt;
  // The same figure-eight, gone round only while it is on the move.
  const t = pet.u + phase;
  const dx = Math.cos(t) * radius;
  const dz = Math.cos(t * 2) * radius;
  g.position.set(Math.sin(t) * radius, 0, Math.sin(t * 2) * radius * 0.5);
  g.rotation.y = Math.atan2(dx, dz);
  const metresPerSecond = Math.hypot(dx, dz) * pet.rate * speed;

  const moving = pet.rate > 0.25;
  let move: PetMove = moving ? (pet.rate > (1 + PET_RUN) / 2 ? "run" : "walk") : doing === "wag" ? "wag" : "idle";
  if (!pet.acts[move]) move = move === "run" ? "walk" : "idle";
  const next = pet.acts[move];
  if (next && move !== pet.now) {
    const prev = pet.now ? pet.acts[pet.now] : undefined;
    next.reset().fadeIn(0.3).play();
    prev?.fadeOut(0.3);
    pet.now = move;
  }
  if (next) next.timeScale = move === "walk" || move === "run" ? THREE.MathUtils.clamp(metresPerSecond / (PET_PACE[id][move] * size), 0.6, 1.8) : 1;
  pet.mixer.update(dt);
}

export function preloadPets() {
  for (const id of ["astrodog", "astrokitty"] as PetId[]) useGLTF.preload(modelFile(petUrl(id)), false, true, leanTextures);
}
