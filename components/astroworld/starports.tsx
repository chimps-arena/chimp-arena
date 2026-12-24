"use client";

/**
 * Starports: landing pads with a ship you can board (E) to fly to another
 * starport - the Core and each district. Helios Docks' docked ships are
 * boardable too (registered in property-panel.tsx). The server checks you're
 * really at a ship and moves you; the flight itself is a short cut-scene.
 */

import { Suspense, useEffect } from "react";
import { Html } from "./drei-html";
import { useTouchMode } from "./input-mode";
import * as THREE from "three";
import { STARPORTS, type Cover, type Starport } from "@chimp-arena/shared";
import { endTalk, npcSpec, registerInteractable, type NpcSpec } from "./npcs";
import { VehicleModel, VEHICLES, type ShipId } from "./vehicles";
import { Nearby } from "./nearby";
import { quality } from "./quality";

/** The ship waiting at each starport. */
const PORT_SHIP: Record<string, ShipId> = { core: "ship-agena" };
const shipAt = (port: Starport): ShipId => PORT_SHIP[port.id] ?? "ship-pioneer";

/** Each pad's ship blocks walking (you board it with E, not by walking in). */
export const STARPORT_COVERS: Cover[] = STARPORTS.map((p) => [p.x, p.z, 6.5, 6]);

const padMat = new THREE.MeshStandardMaterial({ color: "#3b3552", metalness: 0.6, roughness: 0.35 });
const lineMat = new THREE.MeshBasicMaterial({ color: "#22d3ee", toneMapped: false });

const portSpec = (port: Starport): NpcSpec => ({
  key: `port:${port.id}`,
  characterId: "",
  role: `Starport · ${port.name}`,
  title: `the ${VEHICLES[shipAt(port)].name}`,
  kind: "port",
  portId: port.id,
  range: 13,
  route: { kind: "post", at: [port.x, port.z], face: port.ry },
  speed: 0,
  phase: 0,
});

function StarportPad({ port }: { port: Starport }) {
  const touch = useTouchMode();
  useEffect(() => registerInteractable(portSpec(port), port.x, port.z), [port]);
  const ship = shipAt(port);
  return (
    <group position={[port.x, 0, port.z]} rotation={[0, port.ry, 0]}>
      <mesh material={padMat} position={[0, 0.12, 0]}>
        <cylinderGeometry args={[11, 11.5, 0.24, 8]} />
      </mesh>
      <mesh material={lineMat} position={[0, 0.25, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[9.6, 10, 8]} />
      </mesh>
      <mesh material={lineMat} position={[0, 0.25, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.2, 3.5, 32]} />
      </mesh>
      <group position={[0, 0.25, 0]}>
        <Nearby within={quality().lotHide}>
          <Suspense fallback={null}>
            <VehicleModel id={ship} length={Math.min(VEHICLES[ship].length, 18)} />
          </Suspense>
        </Nearby>
      </group>
      <pointLight position={[0, 8, 0]} color="#22d3ee" intensity={30} distance={22} />
      <Html position={[0, 9.5, 0]} center distanceFactor={18} style={{ pointerEvents: "none" }}>
        <div className="whitespace-nowrap rounded border border-violet-400/70 bg-black/75 px-2 py-1 text-center text-[11px] font-bold uppercase tracking-wider text-violet-300">
          Starport · {port.name}
          <div className="text-[9px] font-normal normal-case text-white/70">{touch ? "Walk up to the ship and tap Board" : "Press E by the ship to fly anywhere"}</div>
        </div>
      </Html>
    </group>
  );
}

export function Starports() {
  return (
    <>
      {STARPORTS.map((p) => (
        <StarportPad key={p.id} port={p} />
      ))}
    </>
  );
}

/* ------------------------------ boarding UI ------------------------------ */

/** Pick a destination; the server flies you there (or ignores you if you're not at a ship). */
export function TravelPanel({ portKey, onTravel }: { portKey: string; onTravel: (to: string) => void }) {
  const spec = npcSpec(portKey);
  const here = spec?.portId;
  useEffect(() => {
    document.exitPointerLock?.();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") endTalk();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const destinations = STARPORTS.filter((p) => p.id !== here);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-20 top-3 z-30 flex items-end justify-center px-3 touchui:bottom-3">
      <div className="pointer-events-auto max-h-full w-full max-w-md overflow-y-auto gh-panel gh-panel-solid p-4 touchui:p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-lg font-bold">Board {spec?.title ?? "the ship"}</div>
            <div className="text-[11px] uppercase tracking-wider text-violet-300">{spec?.role ?? "Starport"}</div>
          </div>
          <button type="button" onClick={endTalk} className="gh-btn">
            Close <span className="text-white/50 touchui:hidden">(Esc)</span>
          </button>
        </div>
        <div className="mt-3 text-sm text-white/70">Where to?</div>
        <div className="mt-2 grid gap-2 touchui:landscape:grid-cols-2">
          {destinations.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => onTravel(d.id)}
              className="rounded-lg border border-violet-400/40 bg-violet-400/10 px-3 py-2 text-left text-sm font-semibold hover:bg-violet-400/25"
            >
              Fly to {d.name}
              <span className="ml-2 text-xs font-normal text-white/50">{d.id === "core" ? "safe zone" : "combat zone"}</span>
            </button>
          ))}
        </div>
        <div className="mt-2 text-[11px] text-white/40">Free while Astroworld is in testing.</div>
      </div>
    </div>
  );
}

/** Full-screen flight cut-scene while you travel. */
/**
 * The flight cut-scene. It stays in the page and fades in and out; the HUD decides how long it
 * is `up`: the length of the flight, and on a streamed world until the place you land in is built.
 */
export function FlightOverlay({ to, up }: { to: string; up: boolean }) {
  return (
    <div
      aria-hidden={!up}
      className={`pointer-events-none absolute inset-0 z-50 flex items-center justify-center transition-opacity duration-500 ${up ? "opacity-100" : "opacity-0"}`}
      style={{ background: "radial-gradient(ellipse at center, #2a1458 0%, #0a0618 70%)" }}
    >
      <div className="text-center text-white">
        <div className="text-xs uppercase tracking-[0.4em] text-violet-300">In flight</div>
        <div className="mt-2 text-3xl font-black">Flying to {to}…</div>
      </div>
    </div>
  );
}
