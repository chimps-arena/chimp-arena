"use client";

/**
 * Picks how a character is drawn: the artist's rigged .glb model when one is
 * switched on (public/models/characters/index.json, written by
 * scripts/check-models.mjs), otherwise the code-built ChimpRig.
 *
 * Both are driven by the same PoseInput, so a character can move from the
 * code rig to a real model without touching the game logic. A model that
 * fails to load falls back to the code rig instead of breaking the scene.
 */

import { createContext, Suspense, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { leanTextures } from "./texture-budget";
import { quality } from "./quality";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { mapClips, resolveRole, type CharacterLook, type ClipRole } from "@chimp-arena/shared";
import { ChimpRig, HeldRifle, type PoseInput } from "./chimp-rig";

const MODEL_DIR = "/models/characters/";
/** Every model is scaled to this height so artists' unit choices don't matter. */
const TARGET_HEIGHT = 1.9;
const FADE = 0.2;

export type ModelIndex = Record<string, { file: string; lite?: string }>;

/**
 * Which file to load for a character: on Low graphics the phone-sized copy when there is one
 * (colour picture only, 512 px: a fraction of the download; scripts/make-lite-models.mjs),
 * otherwise the full model. The first answer for a character stands for the whole visit, so a
 * change of graphics mid-game never makes a body on screen download again.
 */
const pickedUrl = new Map<string, string>();
function modelUrl(entry: ModelIndex[string]): string {
  let url = pickedUrl.get(entry.file);
  if (!url) {
    url = MODEL_DIR + (quality().textureMax > 0 && entry.lite ? entry.lite : entry.file);
    pickedUrl.set(entry.file, url);
  }
  return url;
}

export const ModelIndexContext = createContext<ModelIndex>({});

/** Load the list of switched-on models once. A missing index just means none yet. */
export async function fetchModelIndex(): Promise<ModelIndex> {
  try {
    const res = await fetch(`${MODEL_DIR}index.json`, { cache: "no-store" });
    return res.ok ? ((await res.json()) as ModelIndex) : {};
  } catch {
    return {};
  }
}

/** Start a character's model downloading before anything needs to draw it (the player's own, at the front door). */
export function preloadCharacter(index: ModelIndex, id: string) {
  const entry = index[id];
  if (entry) useGLTF.preload(modelUrl(entry), false, true, leanTextures);
}

export function CharacterBody({ look, pose }: { look: CharacterLook; pose: () => PoseInput }) {
  const index = useContext(ModelIndexContext);
  const entry = index[look.id];
  const fallback = <ChimpRig look={look} pose={pose} />;
  if (!entry) return fallback;
  const url = modelUrl(entry);
  const fullUrl = MODEL_DIR + entry.file;
  // While the model downloads: nothing for a moment, and only then the stand-in. A model is
  // usually here within a second, and a stand-in shown first means everyone who walks in
  // mid-match is seen changing bodies. (A model that fails gets the stand-in at once.)
  const meanwhile = <After ms={2000}>{fallback}</After>;
  const full = (
    <ModelErrorBoundary key={entry.file} fallback={fallback}>
      <Suspense fallback={meanwhile}>
        <GlbCharacter url={fullUrl} look={look} pose={pose} />
      </Suspense>
    </ModelErrorBoundary>
  );
  if (url === fullUrl) return full;
  // The phone-sized copy; if that file is missing or broken, the full model takes over.
  return (
    <ModelErrorBoundary key={url} fallback={full} what={`phone-sized character model (${look.id})`}>
      <Suspense fallback={meanwhile}>
        <GlbCharacter url={url} look={look} pose={pose} />
      </Suspense>
    </ModelErrorBoundary>
  );
}

/** Its children, but only after `ms`. */
function After({ ms, children }: { ms: number; children: ReactNode }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDue(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return due ? <>{children}</> : null;
}

// Moved to its own file so any model component can use it without circular imports.
export { ModelErrorBoundary } from "./model-error-boundary";
import { ModelErrorBoundary } from "./model-error-boundary";

/* ------------------------------ glb model ------------------------------ */

/**
 * The artists' models come with six clips: idle, walk, run, jump and two
 * emotes. Nothing for holding a rifle, crouching or dying. Those are built
 * here, on top of whatever clip is playing, by moving the model's own bones:
 *
 *  - Rifle: the rifle sits at the right shoulder, pointing where the player
 *    aims. Both arms are bent to reach it (two-bone IK), so the hands stay on
 *    the grip and the fore-end through walking, running and recoil. Sprinting
 *    lowers it across the chest.
 *  - Crouch: the hips drop and both legs are bent so the feet stay where the
 *    clip put them.
 *  - Death: the body falls onto its back and stays down.
 *
 * All of it is skipped for characters who aren't armed, crouched or dead,
 * which is everyone in the Core.
 */

type Bone = THREE.Object3D;
interface Limb {
  upper: Bone;
  lower: Bone;
  end: Bone;
}
interface Skeleton {
  hips: Bone | null;
  spine: Bone | null;
  chest: Bone | null;
  armL: Limb | null;
  armR: Limb | null;
  legL: Limb | null;
  legR: Limb | null;
}

interface GlbRuntime {
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<string, THREE.AnimationAction>>;
  roles: Partial<Record<ClipRole, string>>;
  bones: Skeleton;
  current: string | null;
  /** Eased 0..1 blends. */
  armed: number;
  crouch: number;
  fall: number;
  lowReady: number;
  /** Animation time not yet applied (far-away characters update less often). */
  owed: number;
  frame: number;
}

/** Which move to play for this pose. */
function roleFor(p: PoseInput): ClipRole {
  if (p.dead) return "death";
  if (p.seated) return "drive";
  if (p.y > 0.15) return "jump";
  if (p.armed) return p.speed > 0.5 ? (p.speed > 6.5 ? "run" : "rifleWalk") : "rifleIdle";
  if (p.crouch) return p.speed > 0.4 ? "crouch" : "idle";
  if (p.speed > 6.5) return "run";
  if (p.speed > 0.4) return "walk";
  return "idle";
}

/** three.js strips ":" from names, so Mixamo's "mixamorig:Spine2" arrives as "mixamorigSpine2". */
function findBones(model: THREE.Object3D): Skeleton {
  const find = (...res: RegExp[]): Bone | null => {
    for (const re of res) {
      let hit: Bone | null = null;
      model.traverse((o) => {
        if (!hit && (o as THREE.Bone).isBone && re.test(o.name)) hit = o;
      });
      if (hit) return hit;
    }
    return null;
  };
  const limb = (a: RegExp, b: RegExp, c: RegExp): Limb | null => {
    const upper = find(a);
    const lower = find(b);
    const end = find(c);
    // The solver needs a straight chain: upper -> lower -> end.
    return upper && lower && end && lower.parent === upper && end.parent === lower ? { upper, lower, end } : null;
  };
  return {
    hips: find(/hips$/i),
    spine: find(/spine$/i),
    chest: find(/spine2$/i, /spine1$/i, /spine$/i),
    armL: limb(/left_?arm$/i, /left_?forearm$/i, /left_?hand$/i),
    armR: limb(/right_?arm$/i, /right_?forearm$/i, /right_?hand$/i),
    legL: limb(/left_?upleg$/i, /left_?leg$/i, /left_?foot$/i),
    legR: limb(/right_?upleg$/i, /right_?leg$/i, /right_?foot$/i),
  };
}

const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const vC = new THREE.Vector3();
const vAB = new THREE.Vector3();
const vCB = new THREE.Vector3();
const vAxis = new THREE.Vector3();
const vDir = new THREE.Vector3();
const vE = new THREE.Vector3();
const vP = new THREE.Vector3();
const vS = new THREE.Vector3();
const qParent = new THREE.Quaternion();
const qUpper = new THREE.Quaternion();
const qLower = new THREE.Quaternion();
const qR = new THREE.Quaternion();
const qR2 = new THREE.Quaternion();
const qOld = new THREE.Quaternion();
const qOld2 = new THREE.Quaternion();

/**
 * Bend a two-bone limb (shoulder-elbow-hand or hip-knee-foot) so its end
 * reaches `target`, with the middle joint pushed toward `pole`. World space;
 * world matrices must be current. `weight` blends from the animated pose (0)
 * to the solved one (1).
 */
function solveLimb(limb: Limb, target: THREE.Vector3, pole: THREE.Vector3, weight: number) {
  const { upper, lower, end } = limb;
  if (!upper.parent) return;
  vA.setFromMatrixPosition(upper.matrixWorld);
  vB.setFromMatrixPosition(lower.matrixWorld);
  vC.setFromMatrixPosition(end.matrixWorld);
  const lab = vA.distanceTo(vB);
  const lcb = vB.distanceTo(vC);
  if (lab < 1e-5 || lcb < 1e-5) return;
  upper.parent.matrixWorld.decompose(vS, qParent, vS);
  upper.matrixWorld.decompose(vS, qUpper, vS);
  lower.matrixWorld.decompose(vS, qLower, vS);
  qOld.copy(upper.quaternion);
  qOld2.copy(lower.quaternion);

  // 1. Open or close the middle joint until the end is the right distance from the root.
  const reach = THREE.MathUtils.clamp(vA.distanceTo(target), Math.abs(lab - lcb) + 1e-4, (lab + lcb) * 0.999);
  vAB.copy(vA).sub(vB);
  vCB.copy(vC).sub(vB);
  const cur = vAB.angleTo(vCB);
  const want = Math.acos(THREE.MathUtils.clamp((lab * lab + lcb * lcb - reach * reach) / (2 * lab * lcb), -1, 1));
  vAxis.crossVectors(vAB, vCB);
  if (vAxis.lengthSq() < 1e-10) vAxis.crossVectors(vAB, pole);
  if (vAxis.lengthSq() < 1e-10) return;
  vAxis.normalize();
  qR.setFromAxisAngle(vAxis, want - cur);
  qLower.premultiply(qR);
  vC.copy(vCB).applyQuaternion(qR).add(vB);

  // 2. Swing the whole limb so the end lands on the target.
  vDir.copy(target).sub(vA).normalize();
  qR.setFromUnitVectors(vE.copy(vC).sub(vA).normalize(), vDir);
  vB.sub(vA).applyQuaternion(qR); // root -> middle joint, after the swing

  // 3. Roll it about the root-to-target line so the middle joint points at the pole.
  vE.copy(vB).addScaledVector(vDir, -vB.dot(vDir));
  vP.copy(pole).addScaledVector(vDir, -pole.dot(vDir));
  if (vE.lengthSq() > 1e-10 && vP.lengthSq() > 1e-10) {
    const roll = Math.atan2(vAxis.crossVectors(vE, vP).dot(vDir), vE.dot(vP));
    qR.premultiply(qR2.setFromAxisAngle(vDir, roll));
  }
  qUpper.premultiply(qR);
  qLower.premultiply(qR);

  upper.quaternion.copy(qParent.invert().multiply(qUpper));
  lower.quaternion.copy(qR2.copy(qUpper).invert().multiply(qLower));
  if (weight < 0.999) {
    upper.quaternion.copy(qOld.slerp(upper.quaternion, weight));
    lower.quaternion.copy(qOld2.slerp(lower.quaternion, weight));
  }
}

const footL = new THREE.Vector3();
const footR = new THREE.Vector3();
const footLq = new THREE.Quaternion();
const footRq = new THREE.Quaternion();
const kneePole = new THREE.Vector3();
const elbowPole = new THREE.Vector3();
const handTarget = new THREE.Vector3();
const chestAt = new THREE.Vector3();
const qFoot = new THREE.Quaternion();
const RIFLE_EULER = new THREE.Euler(0, 0, 0, "YXZ");

const ease = (cur: number, to: number, rate: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-rate * dt));

/** Hips down, knees bent, feet left where the clip put them. */
function crouchLegs(rt: GlbRuntime, outer: THREE.Object3D, amount: number) {
  const { hips, legL, legR } = rt.bones;
  if (!hips?.parent || !legL || !legR) return;
  footL.setFromMatrixPosition(legL.end.matrixWorld);
  footR.setFromMatrixPosition(legR.end.matrixWorld);
  legL.end.matrixWorld.decompose(vS, footLq, vS);
  legR.end.matrixWorld.decompose(vS, footRq, vS);
  // The drop is in metres; the hips bone lives in the model's own units.
  const unit = vS.setFromMatrixColumn(hips.parent.matrixWorld, 1).length() || 1;
  hips.position.y -= (amount * 0.4) / unit;
  hips.updateWorldMatrix(false, true);
  // Knees bend forward (the way the character faces).
  kneePole.set(0, 0, 1).transformDirection(outer.matrixWorld);
  for (const [leg, at, q] of [
    [legL, footL, footLq],
    [legR, footR, footRq],
  ] as const) {
    solveLimb(leg, at, kneePole, 1);
    // Keep the foot flat: give it back the direction it had before the shin moved.
    leg.upper.updateWorldMatrix(false, true);
    leg.lower.matrixWorld.decompose(vS, qFoot, vS);
    leg.end.quaternion.copy(qFoot.invert().multiply(q));
  }
}

/** Put the rifle at the right shoulder along the aim, and both hands on it. */
function holdRifle(rt: GlbRuntime, outer: THREE.Object3D, rifle: THREE.Object3D, p: PoseInput) {
  const { chest, armL, armR } = rt.bones;
  if (!chest) return;
  chestAt.setFromMatrixPosition(chest.matrixWorld);
  outer.worldToLocal(chestAt);
  const low = rt.lowReady;
  // Aim where the player looks; sprinting swings it down across the chest.
  const pitch = p.pitch * (1 - low) - 0.5 * low;
  const kick = Math.max(0, 1 - p.sinceShot * 9) * 0.055;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const yaw = low * 0.75;
  const out = 0.27 - kick;
  // The character's right side is -x (it faces +z).
  rifle.position.set(chestAt.x - 0.15 + low * 0.1 + Math.sin(yaw) * cosP * out, chestAt.y - 0.13 - low * 0.08 + sinP * out, chestAt.z + 0.04 + Math.cos(yaw) * cosP * out);
  RIFLE_EULER.set(-pitch - kick * 1.2, yaw, low * 0.25);
  rifle.quaternion.setFromEuler(RIFLE_EULER);
  rifle.updateWorldMatrix(false, false);
  // Trigger hand on the grip, the other on the fore-end; elbows down and out.
  if (armR) {
    elbowPole.set(-0.55, -1, -0.25).transformDirection(outer.matrixWorld);
    solveLimb(armR, handTarget.set(0, -0.05, -0.06).applyMatrix4(rifle.matrixWorld), elbowPole, rt.armed);
  }
  if (armL) {
    elbowPole.set(0.5, -1, 0.1).transformDirection(outer.matrixWorld);
    solveLimb(armL, handTarget.set(0.02, -0.04, 0.3).applyMatrix4(rifle.matrixWorld), elbowPole, rt.armed);
  }
}

function playClip(rt: GlbRuntime, p: PoseInput) {
  const role = roleFor(p);
  const clip = resolveRole(role, rt.roles);
  if (clip && clip !== rt.current) {
    const next = rt.actions[clip];
    const prev = rt.current ? rt.actions[rt.current] : undefined;
    if (next) {
      const once = role === "death" && !!rt.roles.death;
      next.reset();
      next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = once;
      next.fadeIn(FADE).play();
      prev?.fadeOut(FADE);
      rt.current = clip;
    }
  }
  // Match the walk cycle to how fast the character is actually moving, and
  // run it backwards when they back up.
  const cur = rt.current ? rt.actions[rt.current] : undefined;
  if (!cur) return;
  const back = p.forward < -0.3 ? -1 : 1;
  if (role === "walk" || role === "rifleWalk" || role === "crouch") cur.timeScale = back * THREE.MathUtils.clamp(p.speed / 4.5, 0.6, 1.6);
  else if (role === "run") cur.timeScale = back * THREE.MathUtils.clamp(p.speed / 8, 0.8, 1.3);
  else cur.timeScale = 1;
}

function stepGlb(rt: GlbRuntime, outer: THREE.Object3D, tilt: THREE.Object3D | null, rifle: THREE.Object3D | null, p: PoseInput, rawDt: number, camera: THREE.Camera) {
  const dt = Math.min(rawDt, 0.1);
  // Far-away characters animate less often: nobody can tell at that size.
  rt.frame++;
  rt.owed += dt;
  vS.setFromMatrixPosition(outer.matrixWorld);
  const far = vS.distanceToSquared(camera.position);
  const every = far > 110 * 110 ? 6 : far > 55 * 55 ? 3 : 1;
  if (rt.frame % every !== 0) return;
  const step = rt.owed;
  rt.owed = 0;

  rt.armed = ease(rt.armed, p.armed && !p.dead ? 1 : 0, 12, step);
  rt.crouch = ease(rt.crouch, p.crouch && !p.dead && !rt.roles.crouch ? 1 : 0, 10, step);
  rt.fall = ease(rt.fall, p.dead && !rt.roles.death ? 1 : 0, 7, step);
  rt.lowReady = ease(rt.lowReady, p.speed > 6.5 && p.sinceShot > 0.5 ? 1 : 0, 9, step);

  playClip(rt, p);
  // A body on the ground doesn't keep breathing through the idle clip.
  rt.mixer.update(rt.fall > 0.6 ? 0 : step);

  if (tilt) {
    tilt.rotation.x = -rt.fall * (Math.PI / 2) * 0.96;
    tilt.position.y = rt.fall * 0.2;
  }
  if (rifle) rifle.visible = rt.armed > 0.4;

  const { spine, chest } = rt.bones;
  // Crouch hunches the back a little.
  if (spine && rt.crouch > 0.01) spine.rotation.x += rt.crouch * 0.3;
  // Aim: bend the upper spine with the camera pitch on top of the animation.
  if (chest && rt.armed > 0.01) chest.rotation.x -= p.pitch * 0.6 * rt.armed * (1 - rt.lowReady);

  if (rt.armed < 0.01 && rt.crouch < 0.01) return;
  outer.updateWorldMatrix(true, true);
  if (rt.crouch > 0.01) crouchLegs(rt, outer, rt.crouch);
  if (rt.armed > 0.01 && rifle) holdRifle(rt, outer, rifle, p);
}

/** One measurement per model file: every copy of a model is the same size. */
const boundsByUrl = new Map<string, THREE.Box3>();
const vBound = new THREE.Vector3();

/**
 * The model's size as posed by its skeleton. three.js can do this exactly
 * (Box3.setFromObject(scene, true)) but it runs every vertex through its
 * bones in JavaScript: ~0.2 s of frozen page per character, and the Core loads
 * 23 of them. One vertex in six finds the same top, bottom and sides to within
 * a few millimetres, and the answer is kept per file.
 */
function posedBounds(url: string, scene: THREE.Object3D): THREE.Box3 {
  const known = boundsByUrl.get(url);
  if (known) return known;
  const box = new THREE.Box3();
  scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    const count = mesh.geometry.getAttribute("position")?.count ?? 0;
    for (let i = 0; i < count; i += 6) {
      // getVertexPosition applies the bones for skinned meshes.
      mesh.getVertexPosition(i, vBound);
      box.expandByPoint(vBound.applyMatrix4(mesh.matrixWorld));
    }
  });
  if (box.isEmpty()) box.setFromObject(scene, true);
  boundsByUrl.set(url, box);
  return box;
}

function GlbCharacter({ url, look, pose }: { url: string; look: CharacterLook; pose: () => PoseInput }) {
  // Meshopt-compressed models decode locally; no third-party decoder download.
  const gltf = useGLTF(url, false, true, leanTextures);
  const outerRef = useRef<THREE.Group>(null);
  const tiltRef = useRef<THREE.Group>(null);
  const rifleRef = useRef<THREE.Group>(null);

  const model = useMemo(() => {
    const scene = cloneSkinned(gltf.scene);
    // Normalise: TARGET_HEIGHT tall, feet on the ground, centred. Bones must be
    // posed first: skinned bounds follow the skeleton, and Mixamo exports keep
    // the mesh at 1/100 scale under full-size bones - measured unposed, a
    // 1.75 m character reads as 1.75 cm and gets blown up 100x.
    scene.updateMatrixWorld(true);
    const box = posedBounds(url, scene);
    const h = box.max.y - box.min.y || 1;
    const s = TARGET_HEIGHT / h;
    scene.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3());
    scene.position.set(-c.x * s, -box.min.y * s, -c.z * s);
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; // skinned bounds lag behind animation
    });
    return scene;
  }, [gltf.scene, url]);

  const rt = useMemo<GlbRuntime>(() => {
    const mixer = new THREE.AnimationMixer(model);
    const actions: GlbRuntime["actions"] = {};
    for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
    return {
      mixer,
      actions,
      roles: mapClips(gltf.animations.map((a) => a.name)),
      bones: findBones(model),
      current: null,
      armed: 0,
      crouch: 0,
      fall: 0,
      lowReady: 0,
      owed: 0,
      // Spread the far-away updates over different frames.
      frame: model.id % 6,
    };
  }, [model, gltf.animations]);

  useEffect(() => () => void rt.mixer.stopAllAction(), [rt]);

  useFrame((state, dt) => {
    if (outerRef.current) stepGlb(rt, outerRef.current, tiltRef.current, rifleRef.current, pose(), dt, state.camera);
  });

  return (
    <group ref={outerRef}>
      <group ref={tiltRef}>
        <primitive object={model} />
      </group>
      {/* Placed at the shoulder every frame by holdRifle; the hands are bent to reach it. */}
      <group ref={rifleRef} position={[-0.15, 1.28, 0.3]} visible={false}>
        <HeldRifle glow={look.glow} />
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} renderOrder={-1}>
        <circleGeometry args={[0.45, 20]} />
        <meshBasicMaterial color="#000" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  );
}
