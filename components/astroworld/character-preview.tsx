"use client";

/**
 * Dev QA: one character standing in a row, once for every move the game plays, each driven by
 * the same pose input the game gives a real player. What you see here is what a player's body
 * does in a match: the clip the model has for the move (or the one it falls back to), the feet
 * matched to the ground speed, the legs turned toward where it is going, the rifle held, the
 * reload, both deaths.
 *
 *   /astroworld/character-preview?id=rare-rambo          (any roster id; default rare-rambo)
 *   &view=back | side                                     (default: three-quarter front)
 *   &pets=1                                               (the dog and the cat instead)
 *   window.__cpCam = [x, y, z, lookX, lookY, lookZ]       pins the camera (for snapshots)
 *   window.__cpT                                          seconds the poses are keyed to (the reload runs 0-1.5 of every 4, the death 0-5 of every 8)
 */

import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { CHARACTERS, MOVE_SPEED, RELOAD_MS, type CharacterLook } from "@chimp-arena/shared";
import { CharacterBody, fetchModelIndex, ModelIndexContext, type ModelIndex } from "./character-body";
import { idlePose, type PoseInput } from "./chimp-rig";
import { Pet } from "./env-models";

/** A move to show: its label and what the pose is at time t (seconds since the page opened). */
interface Show {
  label: string;
  pose: (p: PoseInput, t: number) => void;
}

const SHOWS: Show[] = [
  { label: "Standing", pose: () => {} },
  { label: "Unarmed, the game's walk (5.2 m/s)", pose: (p) => ((p.speed = MOVE_SPEED.walk), (p.forward = MOVE_SPEED.walk)) },
  { label: "Armed, standing", pose: (p) => (p.armed = true) },
  { label: "Armed, aiming walk (3.4)", pose: (p) => ((p.armed = true), (p.speed = MOVE_SPEED.aim), (p.forward = MOVE_SPEED.aim)) },
  { label: "Armed, walk (5.2)", pose: (p) => ((p.armed = true), (p.speed = MOVE_SPEED.walk), (p.forward = MOVE_SPEED.walk)) },
  { label: "Armed, sprint (8.6)", pose: (p) => ((p.armed = true), (p.speed = MOVE_SPEED.sprint), (p.forward = MOVE_SPEED.sprint)) },
  { label: "Armed, sidestep left", pose: (p) => ((p.armed = true), (p.speed = MOVE_SPEED.walk), (p.strafe = MOVE_SPEED.walk)) },
  { label: "Armed, sidestep right", pose: (p) => ((p.armed = true), (p.speed = MOVE_SPEED.walk), (p.strafe = -MOVE_SPEED.walk)) },
  { label: "Armed, backing up (3.4)", pose: (p) => ((p.armed = true), (p.speed = MOVE_SPEED.aim), (p.forward = -MOVE_SPEED.aim)) },
  { label: "Armed, backing up slowly (1.2)", pose: (p) => ((p.armed = true), (p.speed = 1.2), (p.forward = -1.2)) },
  { label: "Armed, crouched, still", pose: (p) => ((p.armed = true), (p.crouch = true)) },
  { label: "Armed, crouched, moving (2.6)", pose: (p) => ((p.armed = true), (p.crouch = true), (p.speed = MOVE_SPEED.crouch), (p.forward = MOVE_SPEED.crouch)) },
  // A reload every 4 seconds, as long as the game's own.
  { label: "Armed, reloading", pose: (p, t) => ((p.armed = true), (p.reloading = t % 4 < RELOAD_MS / 1000)) },
  // Dies every 8 seconds and gets up again, so both falls come round.
  { label: "Shot (falls, then up again)", pose: (p, t) => ((p.armed = t % 8 >= 5), (p.dead = t % 8 < 5)) },
];

function Posed({ look, show, x, turn }: { look: CharacterLook; show: Show; x: number; turn: number }) {
  const pose = useRef<PoseInput>(idlePose());
  const start = useRef<number | null>(null);
  useFrame(({ clock }) => {
    start.current ??= clock.elapsedTime;
    const p = pose.current;
    const since = p.sinceShot;
    Object.assign(p, idlePose());
    p.sinceShot = since + 0.016;
    const t = clock.elapsedTime - start.current;
    // For snapshots: the time the poses are keyed to (window.__cpT), so a script can wait for "half-way through the reload".
    (globalThis as { __cpT?: number }).__cpT = t;
    show.pose(p, t);
  });
  return (
    <group position={[x, 0, 0]} rotation={[0, turn, 0]}>
      <CharacterBody look={look} pose={() => pose.current} />
      <Html position={[0, -0.25, 0]} center style={{ color: "#f2c94c", font: "12px/1.2 system-ui", width: 110, textAlign: "center", pointerEvents: "none" }}>
        {show.label}
      </Html>
    </group>
  );
}

function CamPin() {
  const { camera, controls, scene } = useThree();
  useEffect(() => {
    (globalThis as { __cpScene?: unknown }).__cpScene = scene;
    const id = setInterval(() => {
      const p = (globalThis as { __cpCam?: number[] }).__cpCam;
      if (!p) return;
      camera.position.set(p[0], p[1], p[2]);
      camera.lookAt(p[3], p[4], p[5]);
      const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
      c?.target?.set(p[3], p[4], p[5]);
      c?.update?.();
    }, 100);
    return () => clearInterval(id);
  }, [camera, controls, scene]);
  return null;
}

export function CharacterPreview({ id, view, pets }: { id: string; view?: string; pets: boolean }) {
  const [models, setModels] = useState<ModelIndex | null>(null);
  useEffect(() => void fetchModelIndex().then(setModels), []);
  const look = CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
  // Bodies face +z; the camera sits on +z. Turned a little so the legs can be read.
  const turn = view === "back" ? Math.PI : view === "side" ? Math.PI / 2 : -0.6;
  const gap = 2.3;
  const width = (SHOWS.length - 1) * gap;
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 100, background: "#14121c" }}>
      <Canvas camera={{ position: [0, 2.2, 15], fov: 55 }} gl={{ antialias: true }}>
        <color attach="background" args={["#1c1926"]} />
        <ambientLight intensity={0.7} />
        <hemisphereLight args={["#cfc4ff", "#3a3050", 1.4]} />
        <directionalLight position={[6, 12, 10]} intensity={2.6} color="#fff1dc" />
        <gridHelper args={[60, 60, "#6b5fa0", "#322c46"]} />
        {models && (
          <ModelIndexContext.Provider value={models}>
            {pets ? (
              <Suspense fallback={null}>
                <group position={[-4, 0, 0]}>
                  <Pet id="astrodog" size={0.75} radius={3} speed={0.3} />
                </group>
                <group position={[4, 0, 0]}>
                  <Pet id="astrokitty" size={0.6} radius={3} speed={0.3} phase={1.3} />
                </group>
              </Suspense>
            ) : (
              SHOWS.map((show, i) => <Posed key={show.label} look={look} show={show} x={i * gap - width / 2} turn={turn} />)
            )}
          </ModelIndexContext.Provider>
        )}
        <OrbitControls makeDefault target={[0, 1, 0]} />
        <CamPin />
      </Canvas>
      <div style={{ position: "absolute", left: 12, top: 10, color: "#ddd", font: "13px system-ui" }}>
        {pets ? "Pets" : `${look.name} (${look.id})`} · dev preview
      </div>
    </div>
  );
}
