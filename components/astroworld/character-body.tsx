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
import { mapClips, resolveAs, RELOAD_MS, type CharacterLook, type ClipRole } from "@chimp-arena/shared";
import { ChimpRig, HeldRifle, type PoseInput } from "./chimp-rig";

const MODEL_DIR = "/models/characters/";
/** Every model is scaled to this height so artists' unit choices don't matter. */
const TARGET_HEIGHT = 1.9;

/**
 * A character remade from the art team's reference picture carries that picture's own light and
 * shade in its colours (scripts/meshy-character-art.mjs marks its material "painted"). Lit by the
 * scene alone it comes out darker and duller than the art wherever the scene is dim, which in the
 * Arena is most of the time. So it shows this share of its own colours whatever the light, and
 * takes the rest from the scene: it still darkens in shadow and picks up the lamps' colours.
 * The site's roster shows such a model wholly in its own colours (components/home/chimp-stage.tsx).
 */
const OWN_LIGHT = 0.45;
function ownLight(material: THREE.Material | THREE.Material[]) {
  for (const m of [material].flat() as THREE.MeshStandardMaterial[]) {
    if (!m.userData.painted || !m.map || m.emissiveMap) continue;
    m.emissiveMap = m.map;
    m.emissive.setScalar(OWN_LIGHT);
    m.color.setScalar(1 - OWN_LIGHT);
    m.needsUpdate = true;
  }
}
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
 * emotes. A model that has been through scripts/meshy-animate.mjs also has
 * combat clips made on its own body: a ready stance, a jog and a run with a
 * rifle, a backpedal, a crouched walk, a reload and two deaths. A model that
 * has not falls back to the nearest move it does have (shared/model-clips).
 *
 * On top of whatever clip is playing, the model's own bones are moved:
 *
 *  - Rifle: the rifle sits at the right shoulder, pointing where the player
 *    aims. Both arms are bent to reach it (two-bone IK), so the hands stay on
 *    the grip and the fore-end through walking, running and recoil. Sprinting
 *    lowers it across the chest. Reloading takes the left hand down to the
 *    magazine, to the belt and back.
 *  - Legs: they turn toward where the body is actually going, and the spine
 *    turns back, so a player who sidesteps keeps facing where they aim instead
 *    of walking forward while sliding sideways.
 *  - Crouch, where there is no crouched clip: the hips drop and both legs are
 *    bent so the feet stay where the clip put them.
 *  - Death, where there is no death clip: the body tips onto its back.
 *
 * The bone work is skipped for characters who are standing or walking straight,
 * unarmed and upright, which is nearly everyone in the Core.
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
  /** Only on a remake in a gown down to the floor: the joint its cloth hangs from (scripts/meshy-character-build.mjs --robe). */
  robe: Bone | null;
  /** Only on a remake with a cape, a cloak or a long coat: the joint that cloth turns on (scripts/meshy-character-build.mjs --cape, --coat). */
  cape: Bone | null;
}

interface GlbRuntime {
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<string, THREE.AnimationAction>>;
  roles: Partial<Record<ClipRole, string>>;
  bones: Skeleton;
  /** For turning the legs under a body that keeps aiming: the spine joints from the hips up to the chest, how the model's nodes above the skeleton are turned, and "up" as the hips' parent sees it. */
  spineChain: Bone[];
  above: THREE.Quaternion;
  up: THREE.Vector3;
  /** The bones turned on top of the clip (hips and spine), each with the clip's own value and the value left there last frame. */
  touched: Touched[];
  /** The same for the hips' height, which a crouch lowers. */
  hipsAt: { clean: THREE.Vector3; mine: THREE.Vector3 };
  /** For a cape: the axis its joint turns on and how far (radians) a full crouch lays it back. The model file carries both. */
  capeLift: { axis: THREE.Vector3; angle: number } | null;
  current: string | null;
  /** The move whose clip is playing (after falling back to one the model has). */
  playing: ClipRole | null;
  /** Eased 0..1 blends. */
  armed: number;
  crouch: number;
  fall: number;
  lowReady: number;
  /** How far the legs are turned toward where the body is going, radians (eased). */
  twist: number;
  /** Going backwards (the clip runs in reverse); and running, not walking. Both with some give, so neither flickers. */
  backward: boolean;
  fast: boolean;
  /** Seconds into a reload; 0 when not reloading. */
  reload: number;
  /** Which way this death falls. */
  fallFront: boolean;
  wasDead: boolean;
  /** Animation time not yet applied (far-away characters update less often). */
  owed: number;
  frame: number;
}

/**
 * How fast each move's clip covers ground at its own speed: metres a second on a body of
 * TARGET_HEIGHT, measured on the models (the speed of a foot against the hips while that foot
 * is on the ground). A clip played at "real speed / this" keeps its feet from sliding.
 * The game's own paces are 2.6 crouched, 3.4 aiming, 5.2 walking and 8.6 sprinting, so its
 * "walk" is a run: playing the artists' 1.45 m/s walk for it is what made bodies skate.
 */
const PACE: Partial<Record<ClipRole, number>> = { walk: 1.45, run: 4.9, crouch: 1.35, rifleWalk: 1.95, rifleRun: 5.6, rifleBack: 1.1 };
/** A clip is never played slower or faster than this, however far the real speed is from its own. */
const SLOWEST = 0.65;
const FASTEST = 1.8;
const RELOAD_S = RELOAD_MS / 1000;

type Roles = Partial<Record<ClipRole, string>>;

/** Walk or run? Whichever clip's own speed is nearer the real one; `fast` is last frame's answer, kept unless the speed has clearly moved on. */
function gait(speed: number, have: Roles, slow: ClipRole, quick: ClipRole, fast: boolean): boolean {
  const a = resolveAs(slow, have);
  const b = resolveAs(quick, have);
  if (!a || !b || a === b) return false;
  const pa = PACE[a];
  const pb = PACE[b];
  // Clips nobody has measured: the old rule (only a sprint runs).
  const from = pa && pb ? Math.sqrt(pa * pb) * 1.15 : 6.5;
  return speed > from * (fast ? 0.85 : 1);
}

/** Which move to play for this pose. */
function roleFor(rt: GlbRuntime, p: PoseInput): ClipRole {
  if (p.dead) return rt.fallFront ? "deathFront" : "death";
  if (p.seated) return "drive";
  if (p.y > 0.15) return "jump";
  if (p.armed) {
    // Crouched and still keeps the plain stance under the squat: the ready stance is already half-way down, and the two together sat the body on the floor.
    if (p.speed <= 0.5) return p.reloading ? "reload" : p.crouch ? "idle" : "rifleIdle";
    if (p.crouch && rt.roles.crouch) return "crouch";
    rt.fast = gait(p.speed, rt.roles, "rifleWalk", "rifleRun", rt.fast);
    if (rt.fast) return "rifleRun";
    return rt.backward && rt.roles.rifleBack ? "rifleBack" : "rifleWalk";
  }
  if (p.speed <= 0.4) return "idle";
  if (p.crouch) return "crouch";
  rt.fast = gait(p.speed, rt.roles, "walk", "run", rt.fast);
  return rt.fast ? "run" : "walk";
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
    robe: find(/robe$/i),
    cape: find(/cape$/i),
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

/**
 * A bone the game turns on top of its clip. The animation mixer only writes a bone when the
 * clip's value for it has changed since the frame before, so a joint the clip holds still (a
 * spine joint through a whole run, the hips' height in a stance) keeps whatever was added to it
 * last frame, and adding to it again every frame spins it round or sinks it through the floor.
 * So before anything is added, a bone still holding last frame's result gets the clip's own value back.
 */
interface Touched {
  bone: Bone;
  clean: THREE.Quaternion;
  mine: THREE.Quaternion;
}
function fresh(rt: GlbRuntime) {
  for (const t of rt.touched) {
    if (t.bone.quaternion.equals(t.mine)) t.bone.quaternion.copy(t.clean);
    else t.clean.copy(t.bone.quaternion);
  }
  const hips = rt.bones.hips;
  if (!hips) return;
  if (hips.position.equals(rt.hipsAt.mine)) hips.position.copy(rt.hipsAt.clean);
  else rt.hipsAt.clean.copy(hips.position);
}
/** Remember what this frame left on those bones. */
function settle(rt: GlbRuntime) {
  for (const t of rt.touched) t.mine.copy(t.bone.quaternion);
  if (rt.bones.hips) rt.hipsAt.mine.copy(rt.bones.hips.position);
}

/** Where "up" points for a bone whose parent is turned by `frame` (world up, seen from inside that frame). */
const UP = new THREE.Vector3(0, 1, 0);
const qFrame = new THREE.Quaternion();
const qTurn = new THREE.Quaternion();
const qInv = new THREE.Quaternion();

/**
 * Turn the legs toward where the body is going and the spine back by the same amount, shared
 * between its joints, so the chest (and the rifle) keep facing where the player aims.
 * `angle`: radians about straight up, positive to the body's left.
 */
function turnLegs(rt: GlbRuntime, angle: number) {
  const { hips } = rt.bones;
  if (!hips) return;
  hips.quaternion.premultiply(qTurn.setFromAxisAngle(rt.up, angle));
  const n = rt.spineChain.length;
  if (!n) return;
  qFrame.copy(rt.above).multiply(hips.quaternion);
  for (const bone of rt.spineChain) {
    vAxis.copy(UP).applyQuaternion(qInv.copy(qFrame).invert());
    bone.quaternion.premultiply(qTurn.setFromAxisAngle(vAxis, -angle / n));
    qFrame.multiply(bone.quaternion);
  }
}

/** Where the left hand goes during a reload, in the rifle's own space: the fore-end and the magazine. The belt is found on the body. */
const HAND_FORE = new THREE.Vector3(0.02, -0.04, 0.3);
const HAND_MAG = new THREE.Vector3(0.0, -0.17, 0.09);
const vFore = new THREE.Vector3();
const vMag = new THREE.Vector3();
const vBelt = new THREE.Vector3();
const smooth = (x: number) => {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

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
  const { hips, legL, legR, robe, cape } = rt.bones;
  if (!hips?.parent || !legL || !legR) return;
  footL.setFromMatrixPosition(legL.end.matrixWorld);
  footR.setFromMatrixPosition(legR.end.matrixWorld);
  legL.end.matrixWorld.decompose(vS, footLq, vS);
  legR.end.matrixWorld.decompose(vS, footRq, vS);
  // The drop is in metres; the hips bone lives in the model's own units.
  const unit = vS.setFromMatrixColumn(hips.parent.matrixWorld, 1).length() || 1;
  hips.position.y -= (amount * 0.4) / unit;
  hips.updateWorldMatrix(false, true);
  // A cape hangs from the hips and would sink through the floor with them: it is laid back as far as keeps its hem on the ground.
  if (cape && rt.capeLift) cape.quaternion.multiply(qTurn.setFromAxisAngle(rt.capeLift.axis, rt.capeLift.angle * amount));
  // A gown down to the floor sinks with the hips, legs and all: knees bent under it would come out through the cloth.
  if (robe) return;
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
  // Through a reload (0..1) the rifle tips up and rolls over, in and out again.
  const loading = rt.reload > 0 ? Math.min(1, rt.reload / RELOAD_S) : 0;
  const tip = loading > 0 ? Math.sin(Math.PI * loading) : 0;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const yaw = low * 0.75;
  const out = 0.27 - kick;
  // The character's right side is -x (it faces +z).
  rifle.position.set(chestAt.x - 0.15 + low * 0.1 + Math.sin(yaw) * cosP * out, chestAt.y - 0.13 - low * 0.08 + sinP * out, chestAt.z + 0.04 + Math.cos(yaw) * cosP * out);
  RIFLE_EULER.set(-pitch - kick * 1.2 - tip * 0.3, yaw + tip * 0.12, low * 0.25 + tip * 0.45);
  rifle.quaternion.setFromEuler(RIFLE_EULER);
  rifle.updateWorldMatrix(false, false);
  // Trigger hand on the grip, the other on the fore-end; elbows down and out.
  if (armR) {
    elbowPole.set(-0.55, -1, -0.25).transformDirection(outer.matrixWorld);
    solveLimb(armR, handTarget.set(0, -0.05, -0.06).applyMatrix4(rifle.matrixWorld), elbowPole, rt.armed);
  }
  if (armL) {
    elbowPole.set(0.5, -1, 0.1).transformDirection(outer.matrixWorld);
    vFore.copy(HAND_FORE).applyMatrix4(rifle.matrixWorld);
    if (loading > 0) {
      // Off the fore-end, down to the magazine, away to the belt for a fresh one, back up, back on.
      vMag.copy(HAND_MAG).applyMatrix4(rifle.matrixWorld);
      const hips = rt.bones.hips;
      if (hips) outer.localToWorld(outer.worldToLocal(vBelt.setFromMatrixPosition(hips.matrixWorld)).add(vE.set(0.2, 0.04, 0.1)));
      else vBelt.copy(vMag);
      if (loading < 0.16) handTarget.lerpVectors(vFore, vMag, smooth(loading / 0.16));
      else if (loading < 0.44) handTarget.lerpVectors(vMag, vBelt, smooth((loading - 0.16) / 0.28));
      else if (loading < 0.54) handTarget.copy(vBelt);
      else if (loading < 0.84) handTarget.lerpVectors(vBelt, vMag, smooth((loading - 0.54) / 0.3));
      else handTarget.lerpVectors(vMag, vFore, smooth((loading - 0.84) / 0.16));
    } else handTarget.copy(vFore);
    solveLimb(armL, handTarget, elbowPole, rt.armed);
  }
}

function playClip(rt: GlbRuntime, p: PoseInput) {
  const role = roleFor(rt, p);
  // The move the model really has for it (a model without combat clips walks where another jogs with a rifle).
  const as = resolveAs(role, rt.roles);
  const clip = as ? rt.roles[as]! : null;
  // Also when the clip that should be playing has been stopped under it: in development React
  // mounts every component twice, and the first mount's clean-up stops this body's clips after
  // its first frame has already started one. Without this the body froze as modelled.
  if (clip && (clip !== rt.current || !rt.actions[clip]?.isScheduled())) {
    const next = rt.actions[clip];
    const prev = rt.current && rt.current !== clip ? rt.actions[rt.current] : undefined;
    if (next) {
      const once = as === "death" || as === "deathFront" || as === "reload";
      next.reset();
      next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = once;
      next.fadeIn(FADE).play();
      prev?.fadeOut(FADE);
      rt.current = clip;
    }
  }
  rt.playing = clip ? as : null;
  const cur = rt.current ? rt.actions[rt.current] : undefined;
  if (!cur || !as) return;
  const own = PACE[as];
  if (own) {
    // Feet to the ground: the clip's own pace against the real one. A backpedal clip already goes
    // backwards; any other clip is run in reverse for a body that is backing up.
    const back = rt.backward && as !== "rifleBack" ? -1 : 1;
    cur.timeScale = back * THREE.MathUtils.clamp(p.speed / own, SLOWEST, FASTEST);
  } else if (as === "reload") cur.timeScale = cur.getClip().duration / RELOAD_S; // the clip, in the time a reload takes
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

  // Each death falls its own way.
  if (p.dead && !rt.wasDead) rt.fallFront = Math.random() < 0.5;
  rt.wasDead = p.dead;
  rt.reload = p.reloading && p.armed && !p.dead ? rt.reload + step : 0;

  // Which way the body is going, against the way it faces: 0 ahead, a quarter turn to its left, half a turn back.
  const going = p.speed > 0.5 && !p.dead && !p.seated;
  let turn = 0;
  if (going) {
    const way = Math.atan2(p.strafe, p.forward);
    rt.backward = Math.abs(way) > (rt.backward ? 1.4 : 1.9);
    // Backing up, the legs face the other way round and the clip runs in reverse.
    turn = rt.backward ? way - Math.sign(way) * Math.PI : way;
    turn = THREE.MathUtils.clamp(turn, -1.35, 1.35);
  } else rt.backward = false;
  rt.twist = ease(rt.twist, turn, 10, step);

  playClip(rt, p);

  rt.armed = ease(rt.armed, p.armed && !p.dead ? 1 : 0, 12, step);
  // The squat is only for bodies whose clip is not already crouched.
  rt.crouch = ease(rt.crouch, p.crouch && !p.dead && rt.playing !== "crouch" ? 1 : 0, 10, step);
  rt.fall = ease(rt.fall, p.dead && !rt.roles.death ? 1 : 0, 7, step);
  rt.lowReady = ease(rt.lowReady, p.speed > 6.5 && p.sinceShot > 0.5 ? 1 : 0, 9, step);

  // A body on the ground doesn't keep breathing through the idle clip.
  rt.mixer.update(rt.fall > 0.6 ? 0 : step);
  fresh(rt);
  if (Math.abs(rt.twist) > 0.01) turnLegs(rt, rt.twist);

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

  if (rt.armed < 0.01 && rt.crouch < 0.01) {
    settle(rt);
    return;
  }
  outer.updateWorldMatrix(true, true);
  if (rt.crouch > 0.01) crouchLegs(rt, outer, rt.crouch);
  if (rt.armed > 0.01 && rifle) holdRifle(rt, outer, rifle, p);
  settle(rt);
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

/** Everything one body needs to animate (outside the component: it reads and builds three.js objects). */
function makeRuntime(model: THREE.Object3D, animations: THREE.AnimationClip[]): GlbRuntime {
  const mixer = new THREE.AnimationMixer(model);
  const actions: GlbRuntime["actions"] = {};
  for (const clip of animations) actions[clip.name] = mixer.clipAction(clip);
  const bones = findBones(model);
  // The spine from the hips up to the chest, joint by joint (empty if the model is not built that way).
  const spineChain: Bone[] = [];
  for (let b: Bone | null = bones.chest; b && b !== bones.hips; b = b.parent) spineChain.unshift(b);
  if (spineChain[0]?.parent !== bones.hips) spineChain.length = 0;
  // How the model's own nodes above the skeleton are turned (they never move), and "up" as the hips see it.
  const above = new THREE.Quaternion();
  for (let o: THREE.Object3D | null = bones.hips?.parent ?? null; o; o = o === model ? null : o.parent) above.premultiply(o.quaternion);
  const turned = new Set<Bone>(spineChain);
  for (const b of [bones.hips, bones.spine, bones.chest]) if (b) turned.add(b);
  // A cape's joint says how to lay the cloth back in a crouch; it is then one more bone turned on top of the clip.
  const lift = bones.cape?.userData.cape as { axis?: number[]; crouch?: number } | undefined;
  const capeLift = lift?.axis?.length === 3 && lift.crouch ? { axis: new THREE.Vector3().fromArray(lift.axis), angle: lift.crouch } : null;
  if (capeLift && bones.cape) turned.add(bones.cape);
  return {
    mixer,
    actions,
    roles: mapClips(animations.map((a) => a.name)),
    bones,
    spineChain,
    above,
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(above.clone().invert()),
    // "mine" starts as something no bone holds, so the first frame takes the clip's value as it is.
    touched: [...turned].map((bone) => ({ bone, clean: bone.quaternion.clone(), mine: new THREE.Quaternion(2, 2, 2, 2) })),
    hipsAt: { clean: bones.hips?.position.clone() ?? new THREE.Vector3(), mine: new THREE.Vector3(NaN, NaN, NaN) },
    capeLift,
    current: null,
    playing: null,
    armed: 0,
    crouch: 0,
    fall: 0,
    lowReady: 0,
    twist: 0,
    backward: false,
    fast: false,
    reload: 0,
    fallFront: false,
    wasDead: false,
    owed: 0,
    // Spread the far-away updates over different frames.
    frame: model.id % 6,
  };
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
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned bounds lag behind animation
      ownLight(mesh.material);
    });
    return scene;
  }, [gltf.scene, url]);

  const rt = useMemo(() => makeRuntime(model, gltf.animations), [model, gltf.animations]);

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
