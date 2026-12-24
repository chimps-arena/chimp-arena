"use client";

/**
 * Light budget: only the few lamps nearest the camera are really lit.
 *
 * Why: three.js shades every lit pixel of every object against every point
 * light in the scene, near or far. The Core has 30-odd decorative ones (bar
 * lamps, neon spill, plaza glow); measured on an Intel Iris Xe laptop on High,
 * the same view ran at 34-41 fps with them and 47 without, and a lamp inside a
 * building across the map cost exactly as much as the one next to you.
 *
 * It also changed the number of lights whenever a building with lamps came
 * into or went out of range, and the shaders are built for an exact number of
 * lights: every such change made the driver rebuild them all (a stutter).
 *
 * How: the lamps written in the scene (<pointLight>) are never lit themselves.
 * They are hidden as they arrive and remembered as "sources". A fixed set of
 * SLOTS real lights stands in for whichever sources matter most right now
 * (nearest, counting how far each one reaches), copying their place, colour
 * and strength every frame, so flickering lamps still flicker. The number of
 * lights three.js sees never changes: no shader rebuilds while you walk.
 * A lamp taking or leaving a slot fades over a moment instead of popping.
 *
 * Low graphics lights none of them, as before (signs and neon are self-lit).
 * Lights marked userData.keepLight are left alone (the muzzle flash).
 * `?lights=N` sets the number of slots (speed comparisons).
 */

import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { quality } from "./quality";

/** Lamps really lit at once on High. */
const SLOTS = 6;
const PICK_EVERY_S = 0.3;
const FADE_S = 0.4;

/** Every decorative lamp in the scene (hidden; a slot shines for it when chosen). */
const sources = new Set<THREE.PointLight>();

/**
 * Call for anything added to the scene: a decorative point light is hidden on
 * the spot (before it can be drawn with, which would change the light count).
 */
export function noteLight(o: THREE.Object3D) {
  const l = o as THREE.PointLight;
  if (!l.isPointLight || l.userData.keepLight || l.userData.budgetSlot) return;
  l.visible = false;
  sources.add(l);
}

interface Slot {
  light: THREE.PointLight;
  src: THREE.PointLight | null;
  /** Its source is no longer among the chosen: fading out, then free. */
  leaving: boolean;
  /** 0-1 fade. */
  gain: number;
}

const camPos = new THREE.Vector3();
const lightPos = new THREE.Vector3();

/** The `count` sources that matter most from where the camera is. */
function pick(scene: THREE.Scene, camera: THREE.Camera, count: number): THREE.PointLight[] {
  camPos.setFromMatrixPosition(camera.matrixWorld);
  const scored: { l: THREE.PointLight; d: number }[] = [];
  for (const l of sources) {
    let shown = true;
    let root: THREE.Object3D = l;
    for (let p = l.parent; p; p = p.parent) {
      if (!p.visible) shown = false;
      root = p;
    }
    if (root !== scene) {
      // Gone with its building. (If it was only between parents, the sweep finds it again.)
      sources.delete(l);
      continue;
    }
    if (!shown) continue; // its building is hidden at this distance
    lightPos.setFromMatrixPosition(l.matrixWorld);
    // How far the camera is outside the lamp's reach: a big plaza light counts from further away.
    const d = l.distance > 0 ? camPos.distanceTo(lightPos) - l.distance : -Infinity;
    scored.push({ l, d });
  }
  scored.sort((a, b) => a.d - b.d);
  return scored.slice(0, count).map((s) => s.l);
}

function assign(slots: Slot[], chosen: THREE.PointLight[]) {
  const want = new Set(chosen);
  for (const s of slots) {
    if (!s.src) continue;
    if (want.has(s.src)) {
      s.leaving = false;
      want.delete(s.src);
    } else s.leaving = true;
  }
  for (const l of want) {
    const free = slots.find((s) => !s.src);
    if (!free) break; // one is still fading out: next pick
    free.src = l;
    free.leaving = false;
    free.gain = 0;
  }
}

/** Every frame: each slot follows its source (place, colour, strength) and fades in or out. */
function shine(slots: Slot[], on: boolean, dt: number) {
  const step = Math.min(dt, 0.1) / FADE_S;
  for (const s of slots) {
    // Low graphics: no lamps at all, and none counted by the shaders.
    s.light.visible = on;
    const src = s.src;
    if (!src) {
      s.light.intensity = 0;
      continue;
    }
    s.gain = s.leaving ? s.gain - step : Math.min(1, s.gain + step);
    if (s.gain <= 0) {
      s.src = null;
      s.light.intensity = 0;
      continue;
    }
    s.light.position.setFromMatrixPosition(src.matrixWorld);
    s.light.color.copy(src.color);
    s.light.intensity = src.intensity * s.gain;
    s.light.distance = src.distance;
    s.light.decay = src.decay;
  }
}

export function LightBudget() {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const [count] = useState(() => {
    const n = Number(new URLSearchParams(window.location.search).get("lights") ?? NaN);
    return Number.isFinite(n) ? Math.max(0, Math.min(16, Math.floor(n))) : SLOTS;
  });
  const slotsRef = useRef<Slot[]>([]);
  const sincePick = useRef(PICK_EVERY_S);

  useEffect(() => {
    const slots: Slot[] = [];
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight("#ffffff", 0, 1, 2);
      light.userData.budgetSlot = true;
      light.name = `lamp-slot-${i}`;
      scene.add(light);
      slots.push({ light, src: null, leaving: false, gain: 0 });
    }
    slotsRef.current = slots;
    return () => {
      for (const s of slots) {
        scene.remove(s.light);
        s.light.dispose();
      }
      slotsRef.current = [];
      // Without a budget the lamps light themselves again.
      for (const l of sources) l.visible = true;
      sources.clear();
    };
  }, [scene, count]);

  useFrame((_, dt) => {
    const on = quality().tier !== "low";
    const slots = slotsRef.current;
    sincePick.current += dt;
    if (sincePick.current >= PICK_EVERY_S) {
      sincePick.current = 0;
      // Lamps the add() hook in shader-gate didn't see (it can be switched off).
      scene.traverse(noteLight);
      assign(slots, on ? pick(scene, camera, count) : []);
    }
    shine(slots, on, dt);
  });
  return null;
}
