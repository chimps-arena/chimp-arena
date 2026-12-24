"use client";

/**
 * Is the scene still being put together?
 *
 * Players should never watch the game assemble itself: models arriving one by
 * one, stand-ins swapping for the real thing, walls appearing as their shaders
 * finish. So the loading screens (the cover behind the front door, the curtain
 * on the way into a match or the world: see HubScene) stay up until this file
 * says the scene has settled, and then fade. What the player sees is a short,
 * calm wait and then a finished place.
 *
 * "Busy" is either of:
 *  - a file in flight: every model and picture the game loads goes through
 *    three.js's shared loading manager, which is watched here from the first
 *    request to the end of unpacking (shrinking textures included), or
 *  - something waiting for its shaders (the shader gate reports its queue).
 *
 * "Settled" is no such work for a short quiet spell: there is always a frame
 * or two between a model finishing its download and its meshes reaching the
 * shader gate, and that must not read as done. Every wait also has a longest
 * time, so a slow connection ends in a scene that is still filling in, never
 * in a loading screen that stays for good.
 */
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

let files = 0;
let gate = 0;
let watching = false;

function watch() {
  if (watching) return;
  watching = true;
  const m = THREE.DefaultLoadingManager;
  const start = m.itemStart;
  const end = m.itemEnd;
  m.itemStart = (url: string) => {
    files++;
    start(url);
  };
  // A failed file ends here too (the manager calls itemError, then itemEnd).
  m.itemEnd = (url: string) => {
    files = Math.max(0, files - 1);
    end(url);
  };
}

/** The shader gate's count of things not shown yet (shader-gate.tsx, every frame). */
export function reportGate(waiting: number) {
  gate = waiting;
}

export const sceneBusy = () => files > 0 || gate > 0;

/**
 * False while `active` and the scene is being built; true once it has been
 * quiet for `quietMs`, or `maxMs` has passed. Starts over whenever `active`
 * turns on again, or `phase` changes (a new place to load).
 *
 * `hold` is the caller's own "not yet": work that has not reached a loader.
 * Joining a room is the case: for a moment after the join nobody has been
 * announced, so nothing is downloading and the scene looks finished. On a slow
 * connection that moment is longer than `quietMs`.
 */
export function useSceneSettled(active: boolean, phase: string | number, quietMs = 450, maxMs = 12_000, hold = false): boolean {
  const [settledFor, setSettledFor] = useState<string | number | null>(null);
  const held = useRef(hold);
  useEffect(() => {
    held.current = hold;
  }, [hold]);
  useEffect(() => {
    if (!active) return;
    watch();
    const began = performance.now();
    let quietSince = began;
    const timer = setInterval(() => {
      const now = performance.now();
      if (held.current || sceneBusy()) quietSince = now;
      if (now - quietSince >= quietMs || now - began >= maxMs) {
        clearInterval(timer);
        setSettledFor(phase);
      }
    }, 90);
    return () => clearInterval(timer);
  }, [active, phase, quietMs, maxMs]);
  return active && settledFor === phase;
}

// Count from the very first request, not from the first loading screen that asks.
if (typeof window !== "undefined") watch();
