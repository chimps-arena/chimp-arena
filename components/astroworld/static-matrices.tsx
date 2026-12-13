"use client";

/**
 * Stops the game re-doing position maths for things that aren't moving.
 *
 * Why: three.js rebuilds every object's position matrix every frame, moving or
 * not. The world is ~4,700 objects and all but ~200 of them (characters,
 * vehicles, effects) never move. Measured on an Intel HD laptop, 15% of every
 * frame went on exactly that.
 *
 * How: each object's position, rotation and scale are remembered. One that
 * hasn't changed for a few seconds is "parked": its matrix is built once more
 * and three.js is told to leave it alone. Every parked object is still
 * compared against its remembered values every frame (ten numbers, far cheaper
 * than the matrix maths), and the moment game code moves it, it is un-parked
 * and updates normally again - so nothing can get stuck. Something that has
 * been un-parked once is treated as a mover and waits much longer before it is
 * parked again.
 *
 * Left alone entirely: bones and skinned meshes (the animation system drives
 * them), cameras, and anything that already manages its own matrix.
 *
 * ?park=0 turns it off, for before/after comparisons.
 */

import { useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";

/** Seconds unchanged before an object is parked. */
const PARK_AFTER_S = 2.5;
/** The same, for something that has moved after being parked once. */
const PARK_MOVER_AFTER_S = 20;
/** Look for new and removed objects this often. */
const RESCAN_S = 1.5;
/** Unparked objects compared per frame (all parked ones are compared every frame). */
const CHECK_PER_FRAME = 500;

interface Rec {
  o: THREE.Object3D;
  parked: boolean;
  mover: boolean;
  /** Clock time of the last change seen. */
  changed: number;
  /** Rescan generation that last saw it in the scene. */
  gen: number;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  sx: number;
  sy: number;
  sz: number;
}

interface State {
  recs: Rec[];
  known: WeakMap<THREE.Object3D, Rec>;
  gen: number;
  sinceScan: number;
  cursor: number;
  clock: number;
}

function skip(o: THREE.Object3D): boolean {
  const k = o as { isBone?: boolean; isSkinnedMesh?: boolean; isCamera?: boolean; isScene?: boolean };
  return !!(k.isBone || k.isSkinnedMesh || k.isCamera || k.isScene);
}

/** True if the object moved since it was last remembered (and remembers the new values). */
function moved(r: Rec): boolean {
  const { position: p, quaternion: q, scale: s } = r.o;
  if (r.px === p.x && r.py === p.y && r.pz === p.z && r.qx === q.x && r.qy === q.y && r.qz === q.z && r.qw === q.w && r.sx === s.x && r.sy === s.y && r.sz === s.z) return false;
  r.px = p.x;
  r.py = p.y;
  r.pz = p.z;
  r.qx = q.x;
  r.qy = q.y;
  r.qz = q.z;
  r.qw = q.w;
  r.sx = s.x;
  r.sy = s.y;
  r.sz = s.z;
  return true;
}

function rescan(scene: THREE.Scene, st: State) {
  st.gen++;
  scene.traverse((o) => {
    let r = st.known.get(o);
    if (!r) {
      // Only ever touch objects that three.js was updating itself.
      if (skip(o) || !o.matrixAutoUpdate) return;
      r = { o, parked: false, mover: false, changed: st.clock, gen: st.gen, px: NaN, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 0, sx: 0, sy: 0, sz: 0 };
      st.known.set(o, r);
      st.recs.push(r);
    }
    r.gen = st.gen;
  });
  // Forget what has left the scene, handing it back the way it was found.
  let w = 0;
  for (const r of st.recs) {
    if (r.gen === st.gen) st.recs[w++] = r;
    else {
      if (r.parked) r.o.matrixAutoUpdate = true;
      st.known.delete(r.o);
    }
  }
  st.recs.length = w;
}

function step(scene: THREE.Scene, st: State, dt: number) {
  st.clock += dt;
  st.sinceScan += dt;
  if (st.sinceScan >= RESCAN_S) {
    st.sinceScan = 0;
    rescan(scene, st);
  }
  const recs = st.recs;
  const n = recs.length;
  if (!n) return;
  // A window of the unparked ones is looked at each frame; parked ones, always.
  const from = st.cursor;
  const to = from + CHECK_PER_FRAME;
  st.cursor = to >= n ? 0 : to;
  for (let i = 0; i < n; i++) {
    const r = recs[i];
    if (r.parked) {
      if (moved(r)) {
        r.parked = false;
        r.mover = true;
        r.changed = st.clock;
        r.o.matrixAutoUpdate = true;
      }
    } else if (i >= from && i < to) {
      if (moved(r)) r.changed = st.clock;
      else if (st.clock - r.changed > (r.mover ? PARK_MOVER_AFTER_S : PARK_AFTER_S) && r.o.matrixAutoUpdate) {
        r.o.updateMatrix();
        r.o.matrixAutoUpdate = false;
        r.parked = true;
      }
    }
  }
}

export function StaticMatrices() {
  const scene = useThree((s) => s.scene);
  const [st] = useState<State>(() => ({ recs: [], known: new WeakMap(), gen: 0, sinceScan: RESCAN_S, cursor: 0, clock: 0 }));
  const [on] = useState(() => new URLSearchParams(window.location.search).get("park") !== "0");
  useFrame((_, dt) => {
    if (on) step(scene, st, Math.min(dt, 0.1));
  });
  return null;
}
