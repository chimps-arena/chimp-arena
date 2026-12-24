"use client";

/**
 * Merges the small parts of a building that never move into one mesh per
 * material, so a hero build costs a handful of draw calls instead of ~300.
 *
 * Why: each hero build (Neon Cantina, Founders Club, The Box...) is the Meshy
 * model plus a few hundred code-made pieces: light strips, rope posts, signs,
 * furniture, trim. Every piece is its own draw call, and on weak GPUs and
 * phones the number of draw calls, not triangles, is what costs.
 *
 * How: watch the subtree once a second. When the set of meshes has stayed the
 * same and in place for a few seconds (models and sign textures loaded), every
 * eligible mesh is baked, in this group's space, into one merged mesh per
 * (material look, attributes, render order); the originals are hidden, not removed,
 * so React still owns them. Anything that moves or is switched back on by game
 * code afterwards undoes the merge, is marked as a mover, and the rest is
 * merged again a few seconds later. Materials are shared, not copied, so
 * colour/glow animation on a material still shows on the merged mesh.
 *
 * Left alone: skinned/instanced/morphing meshes, text (instanced geometry),
 * transparent materials (they need sorting per piece), big meshes (the Meshy
 * model itself is already one efficient draw), anything waiting on the shader
 * gate, and anything marked userData.noMerge.
 *
 * ?merge=0 turns it off, for before/after comparisons.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Seconds the subtree must stay unchanged before merging. */
const SETTLE_TICKS = 3;
/** Meshes bigger than this are already efficient draws; merging them only doubles their memory. */
const MAX_VERTS = 6000;
/** Need at least this many pieces sharing a material for a merge to be worth it. */
const MIN_GROUP = 2;

interface MergeState {
  t: number;
  /** Mesh set signature at the last look. */
  sig: string;
  stable: number;
  /** Each candidate's matrix relative to the group, at the last look. */
  last: WeakMap<THREE.Object3D, Float32Array>;
  /** Pieces that moved or were toggled by game code: never merged again. */
  movers: WeakSet<THREE.Object3D>;
  merged: THREE.Mesh[];
  hidden: THREE.Mesh[];
  /** Each material's look at the last look, to spot materials game code animates. */
  looks: WeakMap<THREE.Material, string>;
  /** Materials seen changing: grouped only with themselves, never by look. */
  animated: WeakSet<THREE.Material>;
}

const isMergedPiece = (o: THREE.Object3D) => !!o.userData.__mergedStatic;

const hex = (c?: THREE.Color) => (c ? `${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)}` : "");
const baseOnBeforeCompile = THREE.Material.prototype.onBeforeCompile;

/**
 * What a material looks like, so pieces that each declare their own copy of
 * the same material (JSX <meshStandardMaterial color=... /> on every post of a
 * rope line) can still share one merged mesh. Shader and patched materials
 * only ever match themselves.
 */
function lookOf(m: THREE.Material): string {
  if ((m as THREE.ShaderMaterial).isShaderMaterial || m.onBeforeCompile !== baseOnBeforeCompile) return m.uuid;
  const x = m as THREE.MeshStandardMaterial & THREE.MeshPhysicalMaterial;
  return [
    m.type, hex(x.color), hex(x.emissive), x.emissiveIntensity, x.map?.uuid, x.emissiveMap?.uuid, x.normalMap?.uuid,
    x.roughnessMap?.uuid, x.metalnessMap?.uuid, x.alphaMap?.uuid, x.aoMap?.uuid, x.roughness, x.metalness, x.envMapIntensity,
    m.opacity, m.side, m.toneMapped, m.vertexColors, x.flatShading, x.fog, m.depthWrite, m.depthTest, m.blending, m.alphaTest,
    m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, x.wireframe, m.colorWrite, m.visible,
  ].join("|");
}

function candidates(root: THREE.Object3D, s: MergeState): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (isMergedPiece(o)) return;
    const m = o as THREE.Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean };
    if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh) return;
    if (s.movers.has(m) || m.userData.noMerge) return;
    const g = m.geometry as THREE.BufferGeometry & { isInstancedBufferGeometry?: boolean };
    if (!g || g.isInstancedBufferGeometry || g.morphAttributes.position || !g.attributes.position) return;
    if (g.attributes.position.count > MAX_VERTS) return;
    const mat = m.material as THREE.Material;
    if (!mat || Array.isArray(mat) || mat.transparent || mat.userData.noMerge) return;
    out.push(m);
  });
  return out;
}

/** Everything under the root that is drawn and isn't ours, so a change of the set is noticed. */
function signature(root: THREE.Object3D): string {
  let n = 0;
  let h = 0;
  root.traverse((o) => {
    if (isMergedPiece(o) || !(o as THREE.Mesh).isMesh) return;
    n++;
    h = (h * 31 + o.id) | 0;
  });
  return `${n}:${h}`;
}

/** Visible all the way up to the root (an LOD-hidden subtree still counts as visible here). */
function shownUnder(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) if (!p.visible) return false;
  return true;
}

const tmp = new THREE.Matrix4();
const inv = new THREE.Matrix4();

function relMatrix(o: THREE.Object3D, rootInv: THREE.Matrix4): THREE.Matrix4 {
  return tmp.multiplyMatrices(rootInv, o.matrixWorld);
}

function unmerge(root: THREE.Object3D, s: MergeState) {
  for (const m of s.merged) {
    root.remove(m);
    m.geometry.dispose();
  }
  for (const h of s.hidden) h.visible = true;
  s.merged = [];
  s.hidden = [];
}

function merge(root: THREE.Object3D, s: MergeState, pieces: THREE.Mesh[], rootInv: THREE.Matrix4) {
  const groups = new Map<string, THREE.Mesh[]>();
  for (const m of pieces) {
    // Only what's drawn now (not switched off, not waiting on the shader gate).
    if (!shownUnder(m, root) || !m.layers.isEnabled(0)) continue;
    const g = m.geometry;
    const attrs = Object.keys(g.attributes).sort().join(",");
    const mat = m.material as THREE.Material;
    const look = s.animated.has(mat) ? mat.uuid : lookOf(mat);
    const key = `${look}|${attrs}|${g.index ? "i" : "n"}|${m.renderOrder}|${m.layers.mask}`;
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }
  for (const list of groups.values()) {
    if (list.length < MIN_GROUP) continue;
    const geos = list.map((m) => {
      const g = m.geometry.clone();
      g.applyMatrix4(relMatrix(m, rootInv));
      // A mirrored piece (negative scale) would come out inside-out.
      if (tmp.determinant() < 0 && g.index) {
        const idx = g.index.array;
        for (let i = 0; i < idx.length; i += 3) {
          const a = idx[i + 1];
          idx[i + 1] = idx[i + 2];
          idx[i + 2] = a;
        }
      }
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, list[0].material);
    mesh.renderOrder = list[0].renderOrder;
    mesh.layers.mask = list[0].layers.mask;
    mesh.userData.__mergedStatic = true;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    mesh.updateMatrixWorld(true);
    s.merged.push(mesh);
    for (const m of list) {
      m.visible = false;
      s.hidden.push(m);
    }
  }
}

function step(root: THREE.Object3D, s: MergeState, dt: number) {
  s.t += dt;
  if (s.t < 1) return;
  s.t = 0;
  root.updateWorldMatrix(true, true);
  inv.copy(root.matrixWorld).invert();

  // Game code moved a piece or switched a hidden one back on: undo, remember it as a mover.
  let broken = false;
  for (const h of s.hidden) {
    const was = s.last.get(h);
    const now = relMatrix(h, inv).elements;
    if (h.visible || !h.parent || (was && !was.every((v, i) => Math.abs(v - now[i]) < 1e-5))) {
      s.movers.add(h);
      broken = true;
    }
  }
  if (broken) {
    unmerge(root, s);
    s.stable = 0;
  }

  // Wait for the subtree to settle: same meshes, nothing moving.
  const sig = signature(root);
  if (sig !== s.sig) {
    if (s.merged.length) unmerge(root, s);
    s.sig = sig;
    s.stable = 0;
  }
  const pieces = candidates(root, s);
  // A material whose look changes is animated by game code (pulsing neon,
  // blinking lamp): it can't stand in for, or be stood in for by, look-alikes.
  for (const m of pieces) {
    const mat = m.material as THREE.Material;
    if (s.animated.has(mat)) continue;
    const look = lookOf(mat);
    const was = s.looks.get(mat);
    s.looks.set(mat, look);
    if (was !== undefined && was !== look) {
      s.animated.add(mat);
      if (s.merged.length) unmerge(root, s);
      s.stable = 0;
    }
  }
  for (const m of pieces) {
    const now = relMatrix(m, inv).elements;
    const was = s.last.get(m);
    if (was && !was.every((v, i) => Math.abs(v - now[i]) < 1e-5)) {
      s.movers.add(m);
      if (s.hidden.includes(m)) unmerge(root, s);
      s.stable = 0;
    }
    if (was) was.set(now);
    else s.last.set(m, new Float32Array(now));
  }
  if (s.merged.length) return;
  if (++s.stable < SETTLE_TICKS) return;
  merge(root, s, candidates(root, s), inv);
}

export function MergeStatic({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  const [on] = useState(() => typeof window === "undefined" || new URLSearchParams(window.location.search).get("merge") !== "0");
  const [s] = useState<MergeState>(() => ({ t: 0, sig: "", stable: 0, last: new WeakMap(), movers: new WeakSet(), merged: [], hidden: [], looks: new WeakMap(), animated: new WeakSet() }));
  useFrame((_, dt) => {
    const g = group.current;
    if (!on || !g) return;
    step(g, s, dt);
    g.userData.__mergeState = s; // read by scripts/astroworld-snapshot.mjs checks
  });
  useEffect(() => {
    const g = group.current;
    return () => {
      if (g) unmerge(g, s);
    };
  }, [s]);
  return <group ref={group}>{children}</group>;
}
