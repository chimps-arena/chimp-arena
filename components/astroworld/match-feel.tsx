"use client";

/**
 * The small things that make a fight read well: the call-out when you get a
 * kill, the radar of the ring, and the short list of keys shown while the
 * mouse is free.
 */

import { memo } from "react";
import { ARENA, ARENA_PIECE_SIZE, arenaPieces } from "@chimp-arena/shared";

/* ------------------------------ kill call-outs ------------------------------ */

export interface KillLine {
  killer: string;
  victim: string;
  victimName: string;
  headshot: boolean;
  at: number;
}

const STREAK_NAME: Record<number, string> = { 2: "Double kill", 3: "Triple kill", 4: "Quad kill" };
const TOAST_MS = 2400;

/** Kills in a row without dying, counted from the kill feed the page keeps. */
export function killStreak(kills: readonly KillLine[], meId: string): number {
  let n = 0;
  for (let i = kills.length - 1; i >= 0; i--) {
    if (kills[i].victim === meId) break;
    if (kills[i].killer === meId) n++;
  }
  return n;
}

/** "Eliminated Caesar" in the middle of the screen when you get a kill, with the streak you are on. */
export function KillToast({ kills, meId, now }: { kills: readonly KillLine[]; meId: string; now: number }) {
  let last: KillLine | undefined;
  for (let i = kills.length - 1; i >= 0 && !last; i--) if (kills[i].killer === meId) last = kills[i];
  if (!last || now - last.at > TOAST_MS) return null;
  const streak = killStreak(kills, meId);
  const call = streak >= 5 ? `Rampage · ${streak}` : STREAK_NAME[streak];
  return (
    <div key={last.at} className="pointer-events-none absolute inset-x-0 top-[62%] z-20 flex flex-col items-center gap-0.5 text-center" role="status">
      {call && <div className="gh-title text-2xl italic text-amber-300 drop-shadow-[0_0_14px_rgba(255,197,61,0.8)] sm:text-3xl">{call}</div>}
      <div className="rounded-md bg-black/55 px-3 py-1 text-sm font-bold text-white">
        <span className="gh-label mr-2 text-red-300">{last.headshot ? "Headshot" : "Eliminated"}</span>
        {last.victimName}
      </div>
    </div>
  );
}

/* --------------------------------- the radar --------------------------------- */

const R_SIZE = 150;
const R_K = R_SIZE / 2 / (ARENA.radius + 3);
const rx = (x: number) => R_SIZE / 2 + (x - ARENA.x) * R_K;
const rz = (z: number) => R_SIZE / 2 - (z - ARENA.z) * R_K;

/** The ring and its cover: never changes, so drawn once. */
const RadarBase = memo(function RadarBase() {
  const { CORE, PILLAR, WALL, CRATE } = ARENA_PIECE_SIZE;
  return (
    <g>
      <circle cx={R_SIZE / 2} cy={R_SIZE / 2} r={ARENA.radius * R_K} fill="rgba(168,85,247,0.1)" stroke="#f5b301" strokeWidth={1.4} />
      {arenaPieces().map((p, i) => {
        if (p.kind === "wall") {
          const len = (WALL.step * 2 + 2.2) * R_K;
          return <rect key={i} x={rx(p.x) - len / 2} y={rz(p.z) - 1.6} width={len} height={3.2} rx={1} fill="#8b6fc2" transform={`rotate(${(-p.ry * 180) / Math.PI} ${rx(p.x)} ${rz(p.z)})`} />;
        }
        const r = (p.kind === "core" ? CORE.r : p.kind === "pillar" ? PILLAR.r : CRATE.r) * R_K;
        return <circle key={i} cx={rx(p.x)} cy={rz(p.z)} r={r} fill={p.kind === "crate" ? "#5d4a85" : "#8b6fc2"} />;
      })}
    </g>
  );
});

/** A top-down view of the ring in place of the world minimap: you (gold) and everyone else (red). */
export function ArenaRadar({ players, meId }: { players: readonly { id: string; x: number; z: number; ry: number; alive?: boolean }[]; meId: string | null }) {
  return (
    <svg
      viewBox={`0 0 ${R_SIZE} ${R_SIZE}`}
      className="h-24 w-24 rounded-full border-2 border-amber-400/70 bg-[#0a0618]/90 shadow-[0_0_18px_-4px_#f5b301] sm:h-[150px] sm:w-[150px] touchui:h-24! touchui:w-24!"
      role="img"
      aria-label="Radar of the arena"
    >
      <RadarBase />
      {players.map((p) =>
        p.alive === false ? null : p.id === meId ? (
          <g key={p.id} transform={`translate(${rx(p.x)} ${rz(p.z)}) rotate(${(-p.ry * 180) / Math.PI + 180})`}>
            <path d="M0,-6 L4,4.5 L0,2.3 L-4,4.5 Z" fill="#fbbf24" stroke="#1a0f00" strokeWidth={0.6} />
          </g>
        ) : (
          <circle key={p.id} cx={rx(p.x)} cy={rz(p.z)} r={2.6} fill="#f87171" stroke="#1a0f00" strokeWidth={0.6} />
        ),
      )}
    </svg>
  );
}

/* ------------------------------ the keys ------------------------------ */

const KEY = "rounded border border-white/25 bg-white/10 px-1.5 py-px text-[10px] font-bold text-white";

function Keys({ rows }: { rows: [string, string][] }) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-left text-[11px] text-white/75">
      {rows.map(([k, what]) => (
        <span key={k} className="flex items-center gap-2">
          <kbd className={KEY}>{k}</kbd>
          {what}
        </span>
      ))}
    </div>
  );
}

const FIGHT_KEYS: [string, string][] = [
  ["WASD", "move"],
  ["Mouse", "aim"],
  ["Shift", "sprint"],
  ["Left click", "fire"],
  ["Space", "jump"],
  ["Right click", "aim down sights"],
  ["C", "crouch"],
  ["R", "reload"],
];
const WORLD_KEYS: [string, string][] = [
  ["E", "talk / use"],
  ["F", "rover"],
  ["M", "world map"],
  ["V", "camera"],
];
const OTHER_KEYS: [string, string][] = [
  ["Tab", "scores"],
  ["Enter", "chat"],
  ["N", "sound"],
  ["Esc", "free the mouse"],
];

/** Shown on desktop while the mouse is free: click to take control, and the keys that matter here. */
export function ControlsCard({ arena }: { arena: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center px-2">
      <div className="gh-panel gh-edge-gold px-5 py-3 text-center">
        <div className="gh-title text-lg text-amber-300">Click to play</div>
        <Keys rows={arena ? [...FIGHT_KEYS, ["Tab", "scores"], ["L", "leave the match"]] : [...FIGHT_KEYS, ...WORLD_KEYS, ...OTHER_KEYS]} />
        {!arena && <div className="mt-2 text-[10px] text-emerald-300/80">No weapons inside the Core. The fighting is in the Arena and out in the districts.</div>}
      </div>
    </div>
  );
}
