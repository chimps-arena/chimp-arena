"use client";

/**
 * Arena matches, client side: the cover on the arena floor, the spectator
 * camera, and the match display (join, countdown, clock, score, results).
 *
 * A match runs in its own server room (server/src/rooms/ArenaRoom.ts). The
 * world on screen is the same one; only the room behind it changes. Fighters
 * play exactly as in the open world. Anyone in the room without a fighter's
 * place has no body there and watches through SpectatorCam.
 *
 * Rules and layout come from shared/src/arena-match.ts, the same file the
 * server reads.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Room } from "@colyseus/sdk";
import {
  ARENA,
  ARENA_MATCH,
  ARENA_PIECE_SIZE,
  ARENA_SEGMENTS,
  ARENA_WALL_HEIGHT,
  arenaGate,
  arenaPieces,
  eventOnNow,
  eventStart,
  groundHeight,
  rankStandings,
  type ArenaPhase,
  type Standing,
} from "@chimp-arena/shared";
import { playerPosition } from "./npcs";
import { BotTag, CrewTag } from "./crew-tag";
import { useReigningCrew } from "./crew-week";
import { GloryEarned } from "./career";

/* ------------------------------ which room ------------------------------ */

/** Where the player is: the open world, or a match room (fighting or watching). */
export interface Venue {
  where: "hub" | "arena";
  /** In a match room: watch only. */
  spectate: boolean;
  /** In the open world: just came back from a match (arrive at the Arena pad). */
  back: boolean;
}
export const OPEN_WORLD: Venue = { where: "hub", spectate: false, back: false };

let venueNow: Venue = OPEN_WORLD;
const venueSubs = new Set<() => void>();
/** The page sets this; the arena scenery and the trial gate read it. */
export const matchRoom = {
  get: () => venueNow,
  set: (v: Venue) => {
    venueNow = v;
    venueSubs.forEach((cb) => cb());
  },
  subscribe: (cb: () => void) => {
    venueSubs.add(cb);
    return () => void venueSubs.delete(cb);
  },
};
export function useInMatchRoom(): boolean {
  return useSyncExternalStore(matchRoom.subscribe, () => venueNow.where === "arena", () => false);
}

interface MatchPlayer {
  name: string;
  crewTag?: string;
  crewColor?: string;
  bot?: boolean;
  x: number;
  y: number;
  z: number;
  ry: number;
  kills: number;
  deaths: number;
  alive: boolean;
}
interface MatchState {
  phase?: string;
  secondsLeft?: number;
  winner?: string;
  killTarget?: number;
  shieldMs?: number;
  players?: { get(id: string): MatchPlayer | undefined; forEach(cb: (p: MatchPlayer, id: string) => void): void; size: number };
}
const stateOf = (room: Room) => room.state as MatchState;

/**
 * Does this room shield a fighter whose game is still loading, and so want to be told when the
 * match is on screen (shared ARENA_READY)? A room running older code does not say so, and must
 * not be told: it would drop the player for sending a message it does not know.
 */
export function wantsReady(room: Room): boolean {
  return (stateOf(room).shieldMs ?? 0) > 0;
}

/** In a match room the rifle only fires while the match is live (the server enforces the same). */
export function fireAllowed(room: Room): boolean {
  const phase = stateOf(room).phase;
  return !phase || phase === "live";
}

let watchingNow = false;
/** True while the spectator camera is running (the play hints hide). */
export const isWatching = () => watchingNow;

/* ------------------------------ the cover ------------------------------ */

const steel = new THREE.MeshStandardMaterial({ color: "#2b2140", metalness: 0.6, roughness: 0.38 });
const dark = new THREE.MeshStandardMaterial({ color: "#1a1428", metalness: 0.5, roughness: 0.5 });
const glow = (hex: string, k: number) => {
  const m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
  m.color.multiplyScalar(k);
  return m;
};
const gold = glow("#f5b301", 1.6);
const violet = glow("#a855f7", 1.8);
const barrier = new THREE.MeshBasicMaterial({ color: "#a855f7", transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });

const { CORE, PILLAR, WALL, CRATE } = ARENA_PIECE_SIZE;
/** A wall is drawn as one slab that sits inside its three cylinders, so nothing you see is hollow. */
const WALL_LEN = WALL.step * 2 + 2.2;
const WALL_THICK = 2;
const CRATE_SIDE = 2.6;

/** Cover on the arena floor and the shut gates. Only drawn in a match room. */
export function ArenaMatchCover() {
  const pieces = useMemo(() => arenaPieces(), []);
  const gates = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < ARENA_SEGMENTS; i++) if (arenaGate(i)) out.push((i / ARENA_SEGMENTS) * Math.PI * 2);
    return out;
  }, []);
  const segLen = (2 * Math.PI * ARENA.radius) / ARENA_SEGMENTS;
  return (
    <group>
      {pieces.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]} rotation={[0, p.ry, 0]}>
          {p.kind === "core" && (
            <>
              <mesh material={steel} position={[0, CORE.h / 2, 0]}>
                <cylinderGeometry args={[CORE.r, CORE.r, CORE.h, 10]} />
              </mesh>
              <mesh material={gold} position={[0, CORE.h + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[CORE.r - 0.5, CORE.r - 0.15, 10]} />
              </mesh>
              <mesh material={violet} position={[0, CORE.h * 0.55, 0]}>
                <cylinderGeometry args={[CORE.r + 0.03, CORE.r + 0.03, 0.14, 10, 1, true]} />
              </mesh>
            </>
          )}
          {p.kind === "pillar" && (
            <>
              <mesh material={steel} position={[0, PILLAR.h / 2, 0]}>
                <cylinderGeometry args={[PILLAR.r, PILLAR.r, PILLAR.h, 8]} />
              </mesh>
              <mesh material={gold} position={[0, PILLAR.h - 0.5, 0]}>
                <cylinderGeometry args={[PILLAR.r + 0.03, PILLAR.r + 0.03, 0.16, 8, 1, true]} />
              </mesh>
            </>
          )}
          {p.kind === "wall" && (
            <>
              <mesh material={dark} position={[0, WALL.h / 2, 0]} scale={[WALL_LEN, WALL.h, WALL_THICK]}>
                <boxGeometry />
              </mesh>
              <mesh material={violet} position={[0, WALL.h + 0.04, 0]} scale={[WALL_LEN, 0.08, 0.3]}>
                <boxGeometry />
              </mesh>
            </>
          )}
          {p.kind === "crate" && (
            <>
              <mesh material={dark} position={[0, CRATE.h / 2, 0]} scale={[CRATE_SIDE, CRATE.h, CRATE_SIDE]}>
                <boxGeometry />
              </mesh>
              <mesh material={gold} position={[0, CRATE.h + 0.03, 0]} scale={[CRATE_SIDE, 0.06, 0.24]}>
                <boxGeometry />
              </mesh>
            </>
          )}
        </group>
      ))}
      {/* the four gates are shut for the match */}
      {gates.map((a) => (
        <mesh
          key={a}
          material={barrier}
          position={[ARENA.x + Math.sin(a) * ARENA.radius, ARENA_WALL_HEIGHT / 2, ARENA.z + Math.cos(a) * ARENA.radius]}
          rotation={[0, a, 0]}
          scale={[segLen + 0.4, ARENA_WALL_HEIGHT, 1]}
        >
          <planeGeometry />
        </mesh>
      ))}
    </group>
  );
}

/* --------------------------- the spectator camera --------------------------- */

/** Who the camera follows ("" = the overview above the ring). */
let followId = "";
const followSubs = new Set<() => void>();
function setFollow(id: string) {
  followId = id;
  followSubs.forEach((cb) => cb());
}
const followStore = {
  get: () => followId,
  subscribe: (cb: () => void) => {
    followSubs.add(cb);
    return () => void followSubs.delete(cb);
  },
};

function fighterIds(room: Room): string[] {
  const ids: string[] = [];
  stateOf(room).players?.forEach((_p, id) => ids.push(id));
  return ids.sort();
}

/** Step to the next (or previous) fighter; past the last one is the overview. */
export function watchNext(room: Room, dir: 1 | -1) {
  const order = ["", ...fighterIds(room)];
  const at = Math.max(0, order.indexOf(followId));
  setFollow(order[(at + dir + order.length) % order.length]);
}
export const watchOverview = () => setFollow("");

const OVERVIEW = { radius: 62, height: 36, turn: 0.06 };
const FOLLOW = { back: 6.5, up: 3.4 };

/**
 * The camera for anyone without a fighter's place: a slow circle above the
 * ring, or over a fighter's shoulder. Arrow keys or a click change fighter;
 * O goes back to the overview.
 */
export function SpectatorCam({ room }: { room: Room }) {
  const gl = useThree((s) => s.gl);
  const want = useRef(new THREE.Vector3());
  const look = useRef(new THREE.Vector3(ARENA.x, 1, ARENA.z));
  const lookWant = useRef(new THREE.Vector3());
  const angle = useRef(0);
  const placed = useRef(false);

  useEffect(() => {
    watchingNow = true;
    setFollow("");
    const el = gl.domElement;
    const typing = () => {
      const a = document.activeElement;
      return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement;
    };
    const key = (e: KeyboardEvent) => {
      if (typing() || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === "arrowright" || k === "d") watchNext(room, 1);
      else if (k === "arrowleft" || k === "a") watchNext(room, -1);
      else if (k === "o") watchOverview();
    };
    const click = () => watchNext(room, 1);
    window.addEventListener("keydown", key);
    el.addEventListener("click", click);
    return () => {
      watchingNow = false;
      window.removeEventListener("keydown", key);
      el.removeEventListener("click", click);
    };
  }, [room, gl]);

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const p = followId ? stateOf(room).players?.get(followId) : undefined;
    if (followId && !p) setFollow(""); // they left
    if (p) {
      const gy = groundHeight(p.x, p.z) + p.y;
      want.current.set(p.x - Math.sin(p.ry) * FOLLOW.back, gy + FOLLOW.up, p.z - Math.cos(p.ry) * FOLLOW.back);
      lookWant.current.set(p.x + Math.sin(p.ry) * 4, gy + 1.5, p.z + Math.cos(p.ry) * 4);
    } else {
      angle.current += dt * OVERVIEW.turn;
      want.current.set(ARENA.x + Math.sin(angle.current) * OVERVIEW.radius, OVERVIEW.height, ARENA.z + Math.cos(angle.current) * OVERVIEW.radius);
      lookWant.current.set(ARENA.x, 1, ARENA.z);
    }
    if (!placed.current) {
      camera.position.copy(want.current);
      look.current.copy(lookWant.current);
      placed.current = true;
    } else {
      const k = 1 - Math.exp(-(p ? 7 : 3) * dt);
      camera.position.lerp(want.current, k);
      look.current.lerp(lookWant.current, k);
    }
    camera.lookAt(look.current);
    const pc = camera as THREE.PerspectiveCamera;
    if (Math.abs(pc.fov - 60) > 0.01) {
      pc.fov = 60;
      pc.updateProjectionMatrix();
    }
  });
  return null;
}

/* ------------------------------ the match HUD ------------------------------ */

/** How close to the Arena (in the open world) the invitation to a match shows. */
const INVITE_RANGE = 95;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** "Saturday 15:00 UTC · in 2d 3h", or that it is on now. */
function eventLine(now: number): string {
  if (eventOnNow(now)) return "Tournament day: on now";
  const mins = Math.max(1, Math.round((eventStart(now) - now) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const left = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${mins % 60}m` : `${mins}m`;
  return `Next tournament: Saturday 15:00 UTC · in ${left}`;
}

interface MatchSnap {
  phase: ArenaPhase;
  secondsLeft: number;
  winner: string;
  killTarget: number;
  rows: Standing[];
  fighter: boolean;
  near: boolean;
  now: number;
}
const EMPTY: MatchSnap = { phase: "", secondsLeft: 0, winner: "", killTarget: ARENA_MATCH.killTarget, rows: [], fighter: false, near: false, now: 0 };

function readMatch(room: Room): MatchSnap {
  const s = stateOf(room);
  const rows: Standing[] = [];
  s.players?.forEach((p, id) => rows.push({ id, name: p.name, crewTag: p.crewTag, crewColor: p.crewColor, bot: p.bot, kills: p.kills, deaths: p.deaths }));
  const me = playerPosition();
  return {
    phase: (s.phase ?? "") as ArenaPhase,
    secondsLeft: s.secondsLeft ?? 0,
    winner: s.winner ?? "",
    killTarget: s.killTarget || ARENA_MATCH.killTarget,
    rows: rankStandings(rows),
    fighter: !!s.players?.get(room.sessionId),
    near: Math.hypot(me.x - ARENA.x, me.z - ARENA.z) < INVITE_RANGE,
    now: Date.now(),
  };
}

// On phones the panel shrinks to a strip: the middle of a small screen is where the fight is.
const PANEL = "rounded-xl border border-amber-400/60 bg-black/75 px-5 py-2 text-center text-white touchui:px-3 touchui:py-1";
const BTN =
  "pointer-events-auto rounded-md border border-amber-400/70 bg-[#1a0f2e]/90 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-amber-300 hover:bg-amber-400/20 touchui:px-2 touchui:py-0.5 touchui:text-[10px]";

/** Whose colours the Arena flies this week (last week's winning crew). Nothing when there is none. */
function ReigningLine() {
  const crew = useReigningCrew();
  if (!crew) return null;
  return (
    <div className="mt-0.5 text-[11px] text-white/70 touchui:hidden">
      This week the Arena flies the colours of <CrewTag tag={crew.tag} color={crew.color} />
      <span style={{ color: crew.color }}>{crew.name}</span>
    </div>
  );
}

function Standings({ rows, meId, max }: { rows: Standing[]; meId: string; max: number }) {
  return (
    <div className="mx-auto mt-1 w-56 text-left text-xs">
      {rows.slice(0, max).map((r, i) => (
        <div key={r.id} className={`flex justify-between gap-3 py-px ${r.id === meId ? "text-amber-300" : "text-white/85"}`}>
          <span className="truncate">
            {i + 1}. <CrewTag tag={r.crewTag} color={r.crewColor} />
            {r.name}
            <BotTag bot={r.bot} />
          </span>
          <span className="tabular-nums">
            {r.kills} / {r.deaths}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Near the Arena in the open world: the invitation to fight or watch. In a
 * match room: the phase, the clock, the score and the results.
 */
export function ArenaMatchHud({
  room,
  venue,
  touch,
  onFight,
  onWatch,
  onLeave,
}: {
  room: Room | null;
  venue: Venue;
  touch: boolean;
  onFight: () => void;
  onWatch: () => void;
  onLeave: () => void;
}) {
  const [snap, setSnap] = useState<MatchSnap>(EMPTY);
  const following = useSyncExternalStore(followStore.subscribe, followStore.get, () => "");
  const inMatch = venue.where === "arena";

  useEffect(() => {
    if (!room) return;
    const t = setInterval(() => setSnap(readMatch(room)), 200);
    return () => clearInterval(t);
  }, [room]);

  // Latest values for the key handler, without re-binding it five times a second.
  const live = useRef({ inMatch, near: false, onFight, onWatch, onLeave });
  useEffect(() => {
    live.current = { inMatch, near: snap.near, onFight, onWatch, onLeave };
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const a = document.activeElement;
      if (e.repeat || a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      const c = live.current;
      if (c.inMatch && k === "l") c.onLeave();
      else if (!c.inMatch && c.near && k === "j") c.onFight();
      else if (!c.inMatch && c.near && k === "k") c.onWatch();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!room) return null;
  const box = "pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-2 touchui:top-2";

  if (!inMatch) {
    if (!snap.near) return null;
    return (
      <div className={box}>
        <div className={PANEL}>
          <div className="text-[10px] uppercase tracking-[0.3em] text-amber-300">Arena matches</div>
          <div className="text-sm font-bold">
            Free-for-all · up to {ARENA_MATCH.maxFighters} fighters · first to {ARENA_MATCH.killTarget}
          </div>
          <div className="mt-1.5 flex justify-center gap-2">
            <button type="button" className={BTN} onClick={onFight}>
              {touch ? "Fight" : "J · Fight"}
            </button>
            <button type="button" className={BTN} onClick={onWatch}>
              {touch ? "Watch" : "K · Watch"}
            </button>
          </div>
          <div className="mt-1.5 text-[11px] text-white/60">{eventLine(snap.now)}</div>
        </div>
      </div>
    );
  }

  const me = snap.rows.find((r) => r.id === room.sessionId);
  const leader = snap.rows[0];
  const followed = following ? snap.rows.find((r) => r.id === following) : undefined;

  if (snap.phase === "results") {
    const place = me ? snap.rows.indexOf(me) + 1 : 0;
    const won = place === 1 && !!snap.winner;
    return (
      <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[radial-gradient(ellipse_at_center,rgba(12,7,32,0.72),rgba(7,5,26,0.2))] p-3 short:p-1.5">
        {/* one column; on a phone held sideways the Glory sits beside the table so it all fits without scrolling (the game turns touch scrolling off) */}
        <div className="gh-panel gh-panel-solid gh-edge-gold pointer-events-auto max-h-full w-full max-w-md overflow-y-auto px-5 py-4 text-center text-white short:max-w-3xl short:px-4 short:py-2">
          <div className="gh-label text-amber-300 short:hidden">Match over</div>
          <div className={`gh-title mt-1 text-3xl italic sm:text-4xl short:mt-0 short:text-2xl ${won ? "text-amber-300" : ""}`}>{won ? "You win" : snap.winner ? `${snap.winner} wins` : "No winner"}</div>
          {me && (
            <div className="mt-1 text-sm text-white/75 short:mt-0 short:text-xs">
              You came <b className="text-white">{ordinal(place)}</b> of {snap.rows.length} · {me.kills} kill{me.kills === 1 ? "" : "s"} · {me.deaths} death{me.deaths === 1 ? "" : "s"}
            </div>
          )}
          <div className="short:grid short:grid-cols-2 short:items-start short:gap-x-4">
            <div className="mx-auto mt-3 w-full max-w-xs text-left text-sm short:col-start-1 short:row-start-1 short:mt-2 short:text-xs">
              <div className="gh-label flex justify-between border-b border-white/10 pb-1 text-white/45">
                <span>Fighter</span>
                <span>Kills / Deaths</span>
              </div>
              {snap.rows.map((r, i) => (
                <div key={r.id} className={`flex justify-between gap-3 py-0.5 short:py-0 ${r.id === room.sessionId ? "font-bold text-amber-300" : "text-white/85"}`}>
                  <span className="truncate">
                    <span className="inline-block w-5 tabular-nums text-white/45">{i + 1}</span>
                    <CrewTag tag={r.crewTag} color={r.crewColor} />
                    {r.name}
                    <BotTag bot={r.bot} />
                  </span>
                  <span className="tabular-nums">
                    {r.kills} / {r.deaths}
                  </span>
                </div>
              ))}
            </div>
            {me && <GloryEarned now={snap.now} className="short:col-start-2 short:row-span-2 short:row-start-1" />}
            <div className="mt-3 flex items-center justify-center gap-3 short:col-start-1 short:row-start-2 short:mt-2">
              <span className="text-xs text-white/60">
                Next match in <b className="tabular-nums text-white">{snap.secondsLeft}s</b>
              </span>
              <button type="button" className={BTN} onClick={onLeave}>
                {touch ? "Leave" : "L · Leave"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={box}>
      <div className={PANEL}>
        <div className="text-[10px] uppercase tracking-[0.3em] text-amber-300 touchui:hidden">Arena match</div>

        {snap.phase === "waiting" && (
          <>
            <div className="text-lg font-black">Fighters are walking out</div>
            <div className="text-[11px] text-white/70">{snap.rows.length} in the ring · the count starts in a moment</div>
            <ReigningLine />
          </>
        )}

        {snap.phase === "countdown" && (
          <>
            <div className="text-4xl font-black tabular-nums text-amber-300">{Math.max(1, snap.secondsLeft)}</div>
            <div className="text-[11px] text-white/70">Weapons free when the count ends · first to {snap.killTarget}</div>
            <ReigningLine />
          </>
        )}

        {snap.phase === "live" && (
          <>
            <div className="flex items-baseline justify-center gap-5">
              <span className={`text-3xl font-black tabular-nums touchui:text-xl ${snap.secondsLeft <= 30 ? "text-red-400" : ""}`}>{clock(snap.secondsLeft)}</span>
              {snap.fighter && me ? (
                <span className="text-3xl font-black tabular-nums text-amber-300 touchui:text-xl">
                  {me.kills}
                  <span className="text-base text-white/50"> / {snap.killTarget}</span>
                </span>
              ) : null}
            </div>
            {leader && leader.kills > 0 && (
              <div className="text-[11px] text-white/70 touchui:hidden">
                {leader.id === room.sessionId ? "You lead" : `${leader.name} leads`} with {leader.kills}
              </div>
            )}
            {!snap.fighter && <Standings rows={snap.rows} meId={room.sessionId} max={5} />}
          </>
        )}

        {!snap.fighter && (
          <div className="mt-1.5 text-[11px] text-white/70">
            {venue.spectate ? "Watching" : "The ring is full: you are in line for the next match"}
            {followed ? ` · ${followed.name}` : " · overview"}
          </div>
        )}
        <div className="mt-1.5 flex flex-wrap justify-center gap-2 touchui:mt-0.5">
          {!snap.fighter && (
            <>
              <button type="button" className={BTN} onClick={() => watchNext(room, -1)}>
                {touch ? "Prev" : "← Prev"}
              </button>
              <button type="button" className={BTN} onClick={() => watchNext(room, 1)}>
                {touch ? "Next" : "Next →"}
              </button>
              <button type="button" className={BTN} onClick={watchOverview}>
                {touch ? "Overview" : "O · Overview"}
              </button>
            </>
          )}
          <button type="button" className={BTN} onClick={onLeave}>
            {touch ? "Leave" : "L · Leave"}
          </button>
        </div>
      </div>
    </div>
  );
}
