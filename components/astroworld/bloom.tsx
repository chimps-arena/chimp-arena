"use client";

/**
 * Glow for neon, lamps and candles (three.js UnrealBloom, no extra packages).
 *
 * Selective by brightness: only pixels brighter than `threshold` (1.0 = pure
 * white) bloom. Ordinary lit surfaces stay below it; light sources opt in by
 * using toneMapped={false} materials with colours pushed above 1 (see neon()
 * in neon-cantina.tsx). Takes over rendering (useFrame priority 1).
 *
 * With or without the glow, this file is what draws each frame (GameBloom), so
 * it is also where drawing slows down behind a loading screen (drawThisFrame in
 * scene-ready.ts).
 *
 * The composer is created and disposed in one effect: React's development
 * double-mount would otherwise leave the frame loop holding a disposed one
 * (black screen).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { qualityStore } from "./quality";
import { drawThisFrame } from "./scene-ready";

/**
 * The game's glow: High graphics only. Phones, tablets and Low graphics skip
 * it to keep their frame rate; their neon is still bright, just without halos.
 */
/** The live bloom pipeline, if any (one per page). */
let liveComposer: EffectComposer | null = null;

/**
 * Where the world is drawn while bloom is on: an off-screen buffer, not the
 * canvas. Shaders are built differently for the two (colour space, tone
 * mapping), so anything compiling shaders ahead of time (shader-gate.tsx) has
 * to aim at this, or it builds the wrong ones and the real ones still stall
 * the first time they are drawn. Null when bloom is off.
 */
export function bloomRenderTarget(): THREE.WebGLRenderTarget | null {
  return liveComposer ? liveComposer.readBuffer : null;
}

/** Whether this device gets the glow at all (when graphics are on High). Not phones; `?bloom=0` turns it off. */
export function bloomAllowed(): boolean {
  return typeof window !== "undefined" && !window.matchMedia("(pointer: coarse)").matches && new URLSearchParams(window.location.search).get("bloom") !== "0";
}

export function GameBloom() {
  // ?bloom=0 turns it off (for speed comparisons). Low graphics (phones, weak
  // GPUs: see quality.ts) skips it too, and it follows a High/Low switch live.
  const [allowed] = useState(bloomAllowed);
  const q = useSyncExternalStore(qualityStore.subscribe, qualityStore.get, qualityStore.getServer);
  return allowed && q.settings.bloom ? <Bloom /> : <Plain />;
}

/** No glow: the frame as fiber itself would draw it, except behind a loading screen. */
function Plain() {
  useFrame(({ gl, scene, camera }) => {
    if (drawThisFrame()) gl.render(scene, camera);
  }, 1);
  return null;
}

export function Bloom({ strength = 0.55, radius = 0.4, threshold = 1 }: { strength?: number; radius?: number; threshold?: number }) {
  const { gl, scene, camera, size } = useThree();
  const composer = useRef<EffectComposer | null>(null);
  const bloom = useRef<UnrealBloomPass | null>(null);

  useEffect(() => {
    const c = new EffectComposer(gl);
    c.addPass(new RenderPass(scene, camera));
    const b = new UnrealBloomPass(new THREE.Vector2(256, 256), strength, radius, threshold);
    c.addPass(b);
    c.addPass(new OutputPass());
    composer.current = c;
    bloom.current = b;
    liveComposer = c;
    return () => {
      composer.current = null;
      if (liveComposer === c) liveComposer = null;
      b.dispose();
      c.dispose();
    };
  }, [gl, scene, camera]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const b = bloom.current;
    if (!b) return;
    b.strength = strength;
    b.radius = radius;
    b.threshold = threshold;
  }, [strength, radius, threshold]);

  useEffect(() => {
    composer.current?.setPixelRatio(gl.getPixelRatio());
    composer.current?.setSize(size.width, size.height);
  }, [gl, size]);

  useFrame((_, dt) => {
    if (!drawThisFrame()) return;
    const c = composer.current;
    if (!c) return gl.render(scene, camera);
    if (c.readBuffer.width !== Math.floor(size.width * gl.getPixelRatio())) {
      c.setPixelRatio(gl.getPixelRatio());
      c.setSize(size.width, size.height);
    }
    c.render(dt);
  }, 1);
  return null;
}
