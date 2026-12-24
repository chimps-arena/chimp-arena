"use client";

/**
 * Chapter 4, "The Grand Prix": Astrocorp's Rover Showroom runs the first
 * Astroworld Grand Prix, a timed rover lap of the wild.
 *
 * Start and finish: a neon arch on the Belt road just outside the Core wall.
 * Press E there in your rover for a 3-2-1 countdown, then go through the
 * checkpoint gates in order: the Starliner Wreck, the Grey Expanse Survey
 * Station, the Crystal Garden, then home. Each landmark's sky beam shows the
 * way and the objective marker points at the next gate.
 *
 * Practice, like the Arena trials: the race runs on your own machine and the
 * result goes to story-state (best lap, reputation with your sponsor).
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { groundHeight, LANDMARKS } from "@chimp-arena/shared";
import { Html } from "./drei-html";
import { useTouchMode } from "./input-mode";
import { sfx } from "./audio";
import { registerInteractable, type NpcSpec } from "./npcs";
import { completeStep, RACE_GOLD_MS, recordRace, storyStore } from "./story-state";

/* ------------------------------ the course ------------------------------ */

export interface Gate {
  name: string;
  x: number;
  z: number;
  /** Heading the gate faces (the way you drive through it). */
  ry: number;
}

/** Start/finish line: on the Belt road, just outside the Core wall, facing out. */
export const START: Gate = { name: "Start / finish", x: 0, z: 138, ry: 0 };

/** Each landmark's gate sits this far out from it, toward where you come from. */
const GATE_OFFSET = 42;

function gateNear(id: string, from: { x: number; z: number }): Gate {
  const l = LANDMARKS.find((m) => m.id === id)!;
  const a = Math.atan2(from.x - l.x, from.z - l.z);
  const x = l.x + Math.sin(a) * GATE_OFFSET;
  const z = l.z + Math.cos(a) * GATE_OFFSET;
  return { name: l.name, x, z, ry: a + Math.PI };
}

const WRECK_GATE = gateNear("wreck", START);
const SURVEY_GATE = gateNear("survey", WRECK_GATE);
const CRYSTAL_GATE = gateNear("crystals", SURVEY_GATE);
/** In order; the lap ends back at START. */
export const CHECKPOINTS: Gate[] = [WRECK_GATE, SURVEY_GATE, CRYSTAL_GATE];

/** Drive within this of a gate's centre to pass it. */
const PASS_RADIUS = 16;
const COUNTDOWN_MS = 3000;
/** A lap that takes longer than this is abandoned (you wandered off). */
const GIVE_UP_MS = 8 * 60_000;

/* ------------------------------ race state ------------------------------ */

export interface RaceState {
  phase: "idle" | "countdown" | "racing" | "done";
  /** countdown: when it goes green; racing: when the clock started. */
  at: number;
  /** Next checkpoint index (CHECKPOINTS.length = heading home). */
  next: number;
  /** Last finished lap (ms), shown on the results card. */
  last: number;
  lastAt: number;
  /** A one-line note for the HUD ("Get in your rover first"). */
  note: string;
  noteAt: number;
}

let race: RaceState = { phase: "idle", at: 0, next: 0, last: 0, lastAt: 0, note: "", noteAt: 0 };
const subs = new Set<() => void>();
function setRace(next: RaceState) {
  race = next;
  subs.forEach((cb) => cb());
}
export const raceStore = {
  get: () => race,
  subscribe: (cb: () => void) => {
    subs.add(cb);
    return () => void subs.delete(cb);
  },
};

/** Where the local player is and whether they're driving (from hub-scene, every frame). */
const racer = { x: 0, z: 0, inRover: false };
export function trackRacer(x: number, z: number, inRover: boolean) {
  racer.x = x;
  racer.z = z;
  racer.inRover = inRover;
}

/** The gate to drive to now, for the objective marker; null when not racing. */
export function raceTarget(): { x: number; z: number } | null {
  if (race.phase !== "racing" && race.phase !== "countdown") return null;
  return race.next < CHECKPOINTS.length ? CHECKPOINTS[race.next] : START;
}

function signUp() {
  completeStep("ch4-signup");
  if (race.phase === "countdown" || race.phase === "racing") return;
  if (!racer.inRover) {
    setRace({ ...race, note: "Get in your rover first (F), then press E at the start line.", noteAt: Date.now() });
    sfx.dry();
    return;
  }
  setRace({ ...race, phase: "countdown", at: Date.now() + COUNTDOWN_MS, next: 0, note: "", noteAt: 0 });
  sfx.ui();
}

/** Frame step: countdown, checkpoints, finish. */
function tickRace() {
  const now = Date.now();
  if (race.phase === "countdown") {
    if (now >= race.at) {
      setRace({ ...race, phase: "racing", at: now });
      sfx.objective();
    }
    return;
  }
  if (race.phase !== "racing") return;
  if (now - race.at > GIVE_UP_MS) {
    setRace({ ...race, phase: "idle", note: "Lap abandoned. Go back to the start line to try again.", noteAt: now });
    return;
  }
  const target = race.next < CHECKPOINTS.length ? CHECKPOINTS[race.next] : START;
  if (Math.hypot(racer.x - target.x, racer.z - target.z) > PASS_RADIUS) return;
  if (race.next < CHECKPOINTS.length) {
    setRace({ ...race, next: race.next + 1 });
    sfx.objective();
    return;
  }
  const ms = now - race.at;
  setRace({ ...race, phase: "done", last: ms, lastAt: now });
  recordRace(ms);
}

/* ------------------------------ the gates ------------------------------ */

const pylonMat = new THREE.MeshStandardMaterial({ color: "#1b1428", metalness: 0.7, roughness: 0.3 });
const neon = (hex: string, k = 1.8) => {
  const m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
  m.color.multiplyScalar(k);
  return m;
};
const NEXT_MAT = neon("#3fdcff", 2);
const DIM_MAT = neon("#3a3f55", 1);
const DONE_MAT = neon("#22c55e", 1.4);
const START_MAT = neon("#f5b301", 1.8);

/** Checkered start banner, drawn once. */
let checker: THREE.MeshBasicMaterial | null = null;
function checkerMat() {
  if (checker) return checker;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d")!;
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 16; x++) {
      g.fillStyle = (x + y) % 2 ? "#111" : "#f4f4f4";
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  checker = new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, toneMapped: false });
  return checker;
}

const ARCH_W = 26;
const ARCH_H = 13;

function Arch({ gate, mat, start }: { gate: Gate; mat: THREE.Material; start?: boolean }) {
  const y = useMemo(() => groundHeight(gate.x, gate.z), [gate.x, gate.z]);
  return (
    <group position={[gate.x, y, gate.z]} rotation={[0, gate.ry, 0]}>
      {[-1, 1].map((s) => (
        <group key={s} position={[(s * ARCH_W) / 2, 0, 0]}>
          {/* pylons reach a few metres into the ground so they stand on slopes */}
          <mesh material={pylonMat} position={[0, ARCH_H / 2 - 2, 0]} scale={[1.2, ARCH_H + 4, 1.2]}>
            <boxGeometry />
          </mesh>
          {/* neon strips on both faces: you see the arch coming and going */}
          {[-1, 1].map((f) => (
            <mesh key={f} material={mat} position={[0, ARCH_H / 2 - 1, f * 0.62]} scale={[0.25, ARCH_H, 0.05]}>
              <boxGeometry />
            </mesh>
          ))}
        </group>
      ))}
      <mesh material={pylonMat} position={[0, ARCH_H, 0]} scale={[ARCH_W + 1.2, 1.4, 1.2]}>
        <boxGeometry />
      </mesh>
      {[-1, 1].map((f) => (
        <mesh key={f} material={start ? checkerMat() : mat} position={[0, ARCH_H, f * 0.62]} scale={[ARCH_W, start ? 1.2 : 0.3, 1]}>
          <planeGeometry />
        </mesh>
      ))}
    </group>
  );
}

const START_SPEC: NpcSpec = {
  key: "gp-start",
  characterId: "",
  role: "Astroworld Grand Prix · a lap of the wild",
  title: "the Grand Prix",
  kind: "trial",
  range: 14,
  route: { kind: "post", at: [START.x, START.z], face: 0 },
  speed: 0,
  phase: 0,
  onUse: () => signUp(),
};

export function GrandPrix() {
  const touch = useTouchMode();
  useEffect(() => registerInteractable(START_SPEC, START.x, START.z), []);
  useFrame(() => tickRace());
  const r = useSyncExternalStore(raceStore.subscribe, raceStore.get, raceStore.get);
  const racing = r.phase === "racing" || r.phase === "countdown";
  return (
    <group>
      <Arch gate={START} mat={START_MAT} start />
      <Html position={[START.x, ARCH_H + 4, START.z]} center distanceFactor={30} zIndexRange={[4, 0]} style={{ pointerEvents: "none" }}>
        <div className="whitespace-nowrap rounded-lg border-2 border-amber-400 bg-[#1a0f2e]/90 px-3 py-1.5 text-center">
          <div className="text-lg font-black tracking-widest text-amber-300">GRAND PRIX</div>
          <div className="text-[10px] text-white/75">{touch ? "In your rover, tap Start at the line" : "In your rover, press E at the line"}</div>
        </div>
      </Html>
      {/* Checkpoint gates show while you race: the next one bright, passed ones green. */}
      {racing &&
        CHECKPOINTS.map((g, i) => <Arch key={g.name} gate={g} mat={i < r.next ? DONE_MAT : i === r.next ? NEXT_MAT : DIM_MAT} />)}
    </group>
  );
}

/* ------------------------------ race HUD ------------------------------ */

export const lapTime = (ms: number) => {
  const s = ms / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};

/** Countdown, lap clock and next gate while racing; a results card after; notes. */
export function RaceHud() {
  const r = useSyncExternalStore(raceStore.subscribe, raceStore.get, raceStore.get);
  const [now, setNow] = useState(() => Date.now());
  const live = r.phase === "racing" || r.phase === "countdown" || now - r.lastAt < 7000 || now - r.noteAt < 5000;
  const tick = useRef<number | null>(null);
  useEffect(() => {
    if (!live) return;
    tick.current = window.setInterval(() => setNow(Date.now()), 100);
    return () => {
      if (tick.current) window.clearInterval(tick.current);
    };
  }, [live]);

  const best = storyStore.get().raceBest;
  const box = "pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center";
  const card = "rounded-xl border border-cyan-300/60 bg-black/75 px-5 py-2 text-center text-white";

  if (r.phase === "countdown") {
    const n = Math.max(1, Math.ceil((r.at - now) / 1000));
    return (
      <div className={box}>
        <div className={card}>
          <div className="text-[10px] uppercase tracking-[0.3em] text-violet-300">Grand Prix</div>
          <div className="text-5xl font-black tabular-nums text-amber-300">{n}</div>
        </div>
      </div>
    );
  }
  if (r.phase === "racing") {
    const gate = r.next < CHECKPOINTS.length ? CHECKPOINTS[r.next] : START;
    return (
      <div className={box}>
        <div className={card}>
          <div className="text-[10px] uppercase tracking-[0.3em] text-violet-300">Grand Prix</div>
          <div className="text-3xl font-black tabular-nums">{lapTime(now - r.at)}</div>
          <div className="text-[11px] text-white/70">
            {r.next < CHECKPOINTS.length ? `Gate ${r.next + 1}/${CHECKPOINTS.length}: ${gate.name}` : "Home to the finish line"} · gold {lapTime(RACE_GOLD_MS)}
            {best > 0 && ` · best ${lapTime(best)}`}
          </div>
        </div>
      </div>
    );
  }
  if (now - r.lastAt < 7000 && r.last > 0) {
    const gold = r.last <= RACE_GOLD_MS;
    const s = storyStore.get();
    return (
      <div className={box}>
        <div className={card}>
          <div className="text-2xl font-black text-amber-300">{gold ? "Grand Prix winner!" : "Lap complete"}</div>
          <div className="text-sm tabular-nums">
            {lapTime(r.last)} · best {lapTime(s.raceBest)}
          </div>
          {!gold && <div className="text-[11px] text-white/60">Gold is {lapTime(RACE_GOLD_MS)}.</div>}
          {s.sponsor && <div className="mt-1 text-[11px] text-white/60">Your sponsor&apos;s favour went up.</div>}
        </div>
      </div>
    );
  }
  if (now - r.noteAt < 5000 && r.note) {
    return (
      <div className={box}>
        <div className={card}>
          <div className="text-sm">{r.note}</div>
        </div>
      </div>
    );
  }
  return null;
}
