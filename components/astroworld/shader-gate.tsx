"use client";

/**
 * Shader gate: new things in the world wait, hidden, until their shaders are
 * compiled, so the page never freezes while the graphics driver works.
 *
 * Why: the first frame that draws a new kind of material makes the browser
 * wait for its shader program to finish compiling. On weak and integrated GPUs
 * (Windows, through ANGLE/Direct3D) that's 0.3-2.3 s per program, and the
 * world has ~65 of them: measured on an Intel HD laptop, 52 of the first
 * 67 seconds were spent frozen in exactly that wait (scripts/astroworld-snapshot.mjs,
 * timing getProgramParameter).
 *
 * How: everything added to the scene is caught the moment it is added (a
 * hook on three.js's own add(), which React and the model loaders both use),
 * so it is hidden before it can be drawn even once. A full sweep a few times
 * a second is the safety net. (Before the hook, the sweep alone let things be
 * drawn for up to a quarter of a second first: measured, 14 of 45 shaders
 * still froze the page, 6.8 s in all.)
 * Each frame, have three.js build the exact programs a batch of them needs
 * (renderer.compile only starts the compile; it doesn't wait), within a few
 * milliseconds' budget. Anything whose programs are ready shows at once; the
 * rest sits on a layer the camera doesn't draw until KHR_parallel_shader_compile
 * says it's ready. The game keeps running meanwhile; models just appear a moment later.
 * Browsers without the extension report "ready" at once, so nothing changes there.
 *
 * On Low graphics it also swaps heavy PBR materials for light ones as things
 * arrive (low-materials.ts): fewer, smaller shaders to compile at all. And it
 * switches off the decorative point lights there: the Core has 21 of them, and
 * every lit pixel of every object is shaded against every one. Signs, screens
 * and neon are self-lit, so the place still glows; what goes is the coloured
 * spill on nearby walls. Lights marked userData.keepLight stay (muzzle flash).
 *
 * With bloom on, the world is drawn into an off-screen buffer, which needs
 * differently built shaders than the canvas does - so the programs are
 * compiled for that buffer (bloomRenderTarget), or they'd be the wrong ones.
 */

import { useEffect, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { bloomRenderTarget } from "./bloom";
import { applyTier, syncLowMaterials } from "./low-materials";
import { quality } from "./quality";

/** The camera never draws this layer (it only draws layer 0). */
const WAITING_LAYER = 31;
/** Never hide anything longer than this, ready or not. */
const MAX_WAIT_MS = 20_000;
const SCAN_EVERY_S = 0.25;
/** Objects prepared per renderer.compile call. */
const BATCH = 64;
/** Time spent preparing per frame, at most (a batch may overrun it once). */
const BUDGET_MS = 6;

type Drawable = THREE.Mesh | THREE.Points | THREE.Line | THREE.Sprite;

interface Waiting {
  obj: Drawable;
  mask: number;
  since: number;
}

interface GateState {
  t: number;
  seen: WeakSet<THREE.Object3D>;
  /** New objects not prepared yet. */
  queue: Drawable[];
  /** Queued objects hidden while they wait their turn: their own layer mask. */
  parked: Map<Drawable, number>;
  /** Prepared, hidden until their programs finish compiling. */
  waiting: Waiting[];
}

/** Everything handed to any Object3D.add() since the last frame. */
const added: THREE.Object3D[] = [];
let hooked = false;
function hookAdd() {
  if (hooked) return;
  hooked = true;
  const add = THREE.Object3D.prototype.add;
  THREE.Object3D.prototype.add = function (this: THREE.Object3D, ...objects: THREE.Object3D[]) {
    for (const o of objects) if (o && o !== this) added.push(o);
    return add.apply(this, objects);
  };
}

function inScene(o: THREE.Object3D, scene: THREE.Scene): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === scene) return true;
  return false;
}

/** Point lights switched off for Low graphics, so High can switch them back on. */
const dimmed = new Set<THREE.Object3D>();

/** Low graphics: decorative point lights off (see the note at the top). */
function applyLightTier(o: THREE.Object3D, low: boolean) {
  if (!(o as THREE.PointLight).isPointLight || o.userData.keepLight) return;
  if (low && o.visible) {
    o.visible = false;
    dimmed.add(o);
  } else if (!low && dimmed.delete(o)) o.visible = true;
}

function isDrawable(o: THREE.Object3D): o is Drawable {
  const d = o as { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
  return !!(d.isMesh || d.isPoints || d.isLine || d.isSprite);
}

function programReady(gl: THREE.WebGLRenderer, m: THREE.Material): boolean {
  const props = gl.properties.get(m) as { currentProgram?: { isReady: () => boolean } };
  return !props.currentProgram || props.currentProgram.isReady();
}

function ready(gl: THREE.WebGLRenderer, o: Drawable): boolean {
  const m = o.material as THREE.Material | THREE.Material[] | undefined;
  if (!m) return true;
  return Array.isArray(m) ? m.every((x) => programReady(gl, x)) : programReady(gl, m);
}

/**
 * Builds the exact programs a batch of objects needs (skinned, instanced,
 * fogged... each is its own variant), with the real scene's lights and fog.
 * renderer.compile takes any object it can traverse, so we hand it the batch.
 * Only starts the compile; doesn't wait for the driver.
 */
function compileBatch(gl: THREE.WebGLRenderer, batch: Drawable[], camera: THREE.Camera, scene: THREE.Scene) {
  const list = {
    traverse: (cb: (o: THREE.Object3D) => void) => batch.forEach((o) => o.parent && cb(o)),
    traverseVisible: () => {},
  };
  // Aim at whatever the world is really drawn into (see bloomRenderTarget).
  const target = bloomRenderTarget();
  const before = gl.getRenderTarget();
  if (target) gl.setRenderTarget(target);
  gl.compile(list as unknown as THREE.Object3D, camera, scene);
  if (target) gl.setRenderTarget(before);
}

function gateStep(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, g: GateState, dt: number) {
  g.t += dt;
  const low = quality().tier === "low";
  // Whatever was added since the last frame, before it is drawn even once.
  if (added.length) {
    for (const root of added.splice(0)) {
      if (!inScene(root, scene)) continue; // not ours, or not attached yet (its attach is caught too)
      root.traverse((o) => {
        applyLightTier(o, low);
        if (!isDrawable(o) || g.seen.has(o)) return;
        applyTier(o, low);
        g.seen.add(o);
        g.queue.push(o);
      });
    }
  }
  if (g.t >= SCAN_EVERY_S) {
    g.t = 0;
    // The safety net, and (on Low graphics) anything whose materials were
    // just swapped for the lighter ones (see low-materials.ts).
    scene.traverse((o) => {
      applyLightTier(o, low);
      if (!isDrawable(o)) return;
      const swapped = applyTier(o, low);
      if (g.seen.has(o) && !swapped) return;
      g.seen.add(o);
      g.queue.push(o);
    });
    if (low) syncLowMaterials();
  }

  // Prepare queued objects a batch at a time within a small time budget per
  // frame (the first load brings ~3,000 at once). Whatever's ready stays
  // visible; the rest waits hidden until its shaders finish compiling.
  const now = performance.now();
  if (g.queue.length) {
    while (g.queue.length && performance.now() - now < BUDGET_MS) {
      const batch = g.queue.splice(0, BATCH);
      compileBatch(gl, batch, camera, scene);
      for (const o of batch) {
        const parked = g.parked.get(o);
        if (ready(gl, o)) {
          if (parked !== undefined) o.layers.mask = parked;
          g.parked.delete(o);
          continue;
        }
        g.waiting.push({ obj: o, mask: parked ?? o.layers.mask, since: now });
        g.parked.delete(o);
        o.layers.set(WAITING_LAYER);
      }
    }
    // Not reached yet this frame: keep hidden so drawing them can't freeze the page.
    for (const o of g.queue) {
      if (g.parked.has(o)) continue;
      g.parked.set(o, o.layers.mask);
      o.layers.set(WAITING_LAYER);
    }
  }

  // Bring back whatever is ready (or has waited long enough).
  if (!g.waiting.length || g.t !== 0) return;
  g.waiting = g.waiting.filter((w) => {
    if (w.obj.parent && !ready(gl, w.obj) && now - w.since < MAX_WAIT_MS) return true;
    w.obj.layers.mask = w.mask;
    return false;
  });
}

export function ShaderGate() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const [g] = useState<GateState>(() => ({ t: SCAN_EVERY_S, seen: new WeakSet(), queue: [], parked: new Map(), waiting: [] }));
  // ?gate=0 turns it off (before/after speed comparisons).
  const [on] = useState(() => new URLSearchParams(window.location.search).get("gate") !== "0");
  useEffect(() => {
    if (on) hookAdd();
  }, [on]);
  useFrame((_, dt) => {
    if (on) gateStep(gl, scene, camera, g, dt);
  });
  return null;
}
