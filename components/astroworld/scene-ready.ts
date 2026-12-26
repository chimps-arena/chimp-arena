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
/** Files asked for and files finished since the last loading screen went up (see loadCount). */
let asked = 0;
let finished = 0;
/** Files that failed to download or unpack, until someone tries them again (see takeFailed). */
const failedFiles = new Set<string>();

function watch() {
  if (watching) return;
  watching = true;
  const m = THREE.DefaultLoadingManager;
  const start = m.itemStart;
  const end = m.itemEnd;
  const error = m.itemError;
  m.itemError = (url: string) => {
    failedFiles.add(url);
    error(url);
  };
  m.itemStart = (url: string) => {
    files++;
    asked++;
    start(url);
  };
  // A failed file ends here too (the manager calls itemError, then itemEnd).
  m.itemEnd = (url: string) => {
    files = Math.max(0, files - 1);
    finished++;
    end(url);
  };
}

/** A loading screen has just gone up: count its files from here. Those already on their way count as asked for. */
export function resetLoadCount() {
  watch();
  asked = files;
  finished = 0;
}

/**
 * The files that have failed since this was last asked, handed over once: whoever takes them
 * is about to load them again (model-error-boundary.tsx). A download cut short on a poor
 * connection arrives as a file that will not unpack ("Invalid typed array length"), and
 * nothing else ever asks for it a second time.
 */
export function takeFailed(): string[] {
  const all = [...failedFiles];
  failedFiles.clear();
  return all;
}

/** How far the loading behind the current screen is, in files (a model's pictures each count as one). */
export const loadCount = () => ({ asked, finished });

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

/* ------------------------------ drawing behind a loading screen ------------------------------ */

/** The loading screens that are up now: the way in (door cover, curtain), a flight. */
const screens = new Set<string>();
/** When the scene will be fully hidden: a screen takes half a second to close, and the scene shows through it until then. */
let coveredFrom = Infinity;
const CLOSING_MS = 550;
let lastDrawn = 0;
/** Milliseconds between drawn frames while a loading screen hides the scene. */
const COVERED_FRAME_MS = 300;

/**
 * A loading screen goes up (true), or starts to lift (false). Call it from a layout effect, so
 * the 3D world knows before its next frame.
 */
export function setLoadingScreen(which: string, up: boolean) {
  const was = screens.size > 0;
  if (up) screens.add(which);
  else screens.delete(which);
  if (screens.size === 0) coveredFrom = Infinity;
  else if (!was) coveredFrom = performance.now() + CLOSING_MS;
}

/**
 * Is the player behind a loading screen (still closing, closed)? Work that would be a stutter
 * in plain view (building a row of lots) is done all at once there, and a little at a time otherwise.
 */
export const loadingScreenUp = () => screens.size > 0;

const covered = () => performance.now() >= coveredFrom;

/**
 * Should the 3D scene be drawn this frame? Asked once a frame by whoever draws it (bloom.tsx).
 *
 * Behind a closed loading screen nobody sees the frames, yet drawing them took a third of the
 * processor's time on the way into the open world (measured: 4.0 s of 11.3 s busy), time taken
 * from the very loading the screen is waiting for. So there the scene is drawn about three times
 * a second instead of sixty. Not never: a model's pictures and shapes only reach the graphics
 * chip the first time it is drawn, and that has to happen behind the screen, a little at a time,
 * not as one long stutter the moment it lifts. Everything else in the frame loop (the shader
 * gate, the loading itself, movement) runs every frame as always.
 */
export function drawThisFrame(): boolean {
  if (!covered()) return true;
  const now = performance.now();
  if (now - lastDrawn < COVERED_FRAME_MS) return false;
  lastDrawn = now;
  return true;
}

/**
 * True once the scene has been in plain view with nothing loading for `ms`, and from then on.
 * The moment for extras that can wait their turn (a video on a kiosk's screen): they then
 * download after the place itself, not in competition with it.
 */
export function useSceneCalm(ms: number, active = true): boolean {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    if (!active || calm) return;
    let since = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      if (loadingScreenUp() || sceneBusy()) since = now;
      else if (now - since >= ms) setCalm(true);
    }, 250);
    return () => clearInterval(timer);
  }, [ms, active, calm]);
  return calm;
}

// Count from the very first request, not from the first loading screen that asks.
if (typeof window !== "undefined") watch();
