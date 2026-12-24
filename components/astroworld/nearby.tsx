"use client";

/**
 * World streaming, for Low graphics (phones).
 *
 * The open world is a kilometre and a half across, and on Low anything past
 * 360 m is hidden in the fog (quality.ts). It used to be built anyway: every
 * lot, walker and ship of every district was downloaded and assembled before
 * the player's first step, most of it never seen in that visit.
 *
 * With `streaming` on, a thing is built only while the player (or the camera)
 * is within sight of it, and taken down again a quarter further out (the
 * margin stops something at the edge from flickering in and out). What is in
 * sight on arrival loads behind the arrival curtain; the rest arrives as the
 * player travels, far off in the fog.
 *
 * High graphics builds the whole world at once, as before.
 */
import { Suspense, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { quality } from "./quality";

/**
 * Where the local player stands (npcs.tsx keeps it up to date). Until they are in the
 * world it is the Core's centre, which is where they arrive: the right place to start building.
 */
export const playerSpot = { x: 0, z: 0 };

/** How much further out than its range a built thing is kept. */
const KEEP = 1.25;

/** Should something `d` metres away be built? `built` = it is now. */
export const inSight = (d: number, range: number, built: boolean) => d <= range * (built ? KEEP : 1);

/** Metres from (x, z) to the nearer of the player and the camera (they part ways on a flight or a cut-scene). */
export function distanceToViewer(x: number, z: number, camera: THREE.Vector3): number {
  return Math.min(Math.hypot(x - playerSpot.x, z - playerSpot.z), Math.hypot(x - camera.x, z - camera.z));
}

const here = new THREE.Vector3();

/**
 * Its children only while the viewer is within `within` metres of this spot. Always, when streaming is off.
 * `otherwise` stands in their place while they are out of range (or still loading): by default, nothing.
 *
 * It is also their loading boundary. A model that is still downloading makes React wait at the
 * nearest boundary above it; with none, that is the whole canvas, which blanks the world and puts
 * the page's "Loading the game" screen back up until that one model has arrived.
 */
export function Nearby({ within, otherwise = null, children }: { within: number; otherwise?: ReactNode; children: ReactNode }) {
  const anchor = useRef<THREE.Group>(null);
  const [built, setBuilt] = useState(() => !quality().streaming);
  // `wait` starts past the interval so what is in sight on arrival starts loading at once: on the
  // second frame, not the first. Things that move (walkers, ships) are put in their place by a
  // parent's frame step, which runs after this one; on the first frame they are all still at the
  // world's centre, right where the player arrives.
  const state = useRef({ built, wait: 1, placed: false });
  useFrame(({ camera }, dt) => {
    const s = state.current;
    if (!s.placed) {
      s.placed = true;
      return;
    }
    s.wait += dt;
    if (s.wait < 0.4 || !anchor.current) return;
    s.wait = 0;
    let want = true;
    if (quality().streaming) {
      anchor.current.getWorldPosition(here);
      want = inSight(distanceToViewer(here.x, here.z, camera.position), within, s.built);
    }
    if (want !== s.built) {
      s.built = want;
      setBuilt(want);
    }
  });
  return (
    <group ref={anchor}>
      <Suspense fallback={otherwise}>{built ? children : otherwise}</Suspense>
    </group>
  );
}
