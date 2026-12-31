"use client";

/**
 * What the screen does when your shot lands, rebuilt from the hit and kill
 * feedback of the founders' earlier game:
 *  - a yellow hit marker that pops at the crosshair (0.45 s);
 *  - a red kill marker that grows, then spins out (0.92 s);
 *  - a skull that floats up and away with what the shot was worth;
 *  - the corners of the screen lighting up gold on a kill.
 *
 * The two markers replay the original animation curves exactly: the keyframes
 * are in app/globals.css ("hit feedback"), next to the numbers they came from.
 * Everything is drawn here in code, so there is no picture to download, and
 * only transforms and opacity move, which costs the 3D canvas nothing.
 */

import { useSyncExternalStore, type CSSProperties } from "react";
import { GLORY, groundHeight, HEAD_FROM, HEADSHOT_DAMAGE, SHOT_DAMAGE } from "@chimp-arena/shared";

/** The kill is announced just before the shot that made it: that shot is the kill marker's, not a second hit marker. */
const SAME_SHOT_MS = 150;
/** How long a marker stays mounted. Its animation is over before this; the HUD clock only ticks four times a second. */
const MARK_MS = 1100;
const POP_MS = 2000;
/** A held trigger lands nine shots a second and a pop-up lasts 0.9 s: room for all of them, so none is cut off mid-fade. */
const MAX_POPS = 12;

/* ------------------------------ skull pop-ups ------------------------------ */

interface Pop {
  id: number;
  at: number;
  kill: boolean;
  /** "+20": the damage of a hit, or the Glory of a kill in a match. Empty for a kill that earns none. */
  text: string;
  /** Where it starts from the crosshair and how far it drifts, in pixels. */
  x: number;
  y: number;
  dx: number;
  dy: number;
}

let pops: readonly Pop[] = [];
let nextId = 1;
const subs = new Set<() => void>();
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => void subs.delete(cb);
};
const getPops = () => pops;
const NO_POPS: readonly Pop[] = [];
const getNoPops = () => NO_POPS;
const tell = () => subs.forEach((cb) => cb());

function add(kill: boolean, text: string) {
  const now = Date.now();
  // Up and away at a random lean, to the side it started on: never down, never back over the target.
  const side = Math.random() < 0.5 ? -1 : 1;
  const lean = side * (0.12 + Math.random() * 0.62);
  const reach = kill ? 112 : 78;
  const pop: Pop = {
    id: nextId++,
    at: now,
    kill,
    text,
    x: side * (18 + Math.random() * 14),
    y: -(16 + Math.random() * 12),
    dx: Math.sin(lean) * reach,
    dy: -Math.cos(lean) * reach,
  };
  pops = [...pops.filter((p) => now - p.at < POP_MS).slice(-(MAX_POPS - 1)), pop];
  tell();
}

function drop(id: number) {
  if (!pops.some((p) => p.id === id)) return;
  pops = pops.filter((p) => p.id !== id);
  tell();
}

/**
 * Was that the head? The server decides the damage and tells everyone only who was hit and where
 * the shot ended, so this reads how high on the fighter that point is, the way the server does.
 */
export function landedOnHead(end: { y: number }, victim: { x: number; y: number; z: number; mode: string } | undefined): boolean {
  if (!victim || victim.mode === "rover") return false;
  return end.y - (groundHeight(victim.x, victim.z) + victim.y) >= HEAD_FROM;
}

export const hitFeedback = {
  /** My shot landed: the damage it did floats off the crosshair with a skull. */
  hit(head: boolean) {
    add(false, `+${head ? HEADSHOT_DAMAGE : SHOT_DAMAGE}`);
  },
  /** I got the kill: a red skull, carrying the Glory the kill is worth when it was in a match. */
  kill(headshot: boolean, inMatch: boolean) {
    add(true, inMatch ? `+${GLORY.perKill + (headshot ? GLORY.perHeadshot : 0)}` : "");
  },
};

/* --------------------------------- drawing --------------------------------- */

/** A plain skull: round crown, two eye sockets, a nose and a short jaw. */
function Skull({ size }: { size: number }) {
  return (
    <svg className="aw-pop-skull" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M12 2.2c-5.1 0-8.6 3.7-8.6 8.4 0 2.6 1.1 4.6 2.7 5.9.5.4.8 1 .8 1.6v1.3c0 1.1.9 2 2 2h6.2c1.1 0 2-.9 2-2v-1.3c0-.6.3-1.2.8-1.6 1.6-1.3 2.7-3.3 2.7-5.9 0-4.7-3.5-8.4-8.6-8.4ZM8.5 9.3c-1.3 0-2.3 1-2.3 2.2s1 2.2 2.3 2.2 2.3-1 2.3-2.2-1-2.2-2.3-2.2Zm7 0c-1.3 0-2.3 1-2.3 2.2s1 2.2 2.3 2.2 2.3-1 2.3-2.2-1-2.2-2.3-2.2ZM12 14.3l-1.2 2.5h2.4L12 14.3Z"
      />
    </svg>
  );
}

/**
 * The four strokes of a hit marker around the crosshair. `from` and `to` are how far along each
 * diagonal a stroke starts and ends, in pixels from the centre.
 */
function Cross({ kill }: { kill: boolean }) {
  const from = kill ? 10 : 7;
  const to = kill ? 27 : 16;
  const width = kill ? 5.5 : 3.5;
  const half = to + width + 4;
  const d = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]
    .map(([sx, sy]) => `M${sx * from} ${sy * from}L${sx * to} ${sy * to}`)
    .join("");
  return (
    <svg
      className={kill ? "aw-mark aw-mark-kill" : "aw-mark aw-mark-hit"}
      viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}
      width={half * 2}
      height={half * 2}
      style={{ left: -half, top: -half }}
      data-aw={kill ? "kill-marker" : "hit-marker"}
    >
      {/* a dark edge first, so the marker reads against bright ground as well as a dark sky */}
      <path d={d} fill="none" stroke="rgba(0,0,0,0.6)" strokeWidth={width + 2.5} strokeLinecap="round" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
    </svg>
  );
}

/**
 * Mount inside the HUD, over the crosshair. `hitAt` and `killAt` are when my last shot landed and
 * when I last got a kill (0 = never); `now` is the HUD's clock.
 */
export function HitFeedback({ hitAt, killAt, now }: { hitAt: number; killAt: number; now: number }) {
  const list = useSyncExternalStore(subscribe, getPops, getNoPops);
  const kill = killAt > 0 && now - killAt < MARK_MS;
  const hit = hitAt > 0 && now - hitAt < MARK_MS && Math.abs(hitAt - killAt) > SAME_SHOT_MS;
  return (
    <>
      {kill && <div key={killAt} className="aw-kill-flash" data-aw="kill-flash" aria-hidden="true" />}
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-10" aria-hidden="true">
        {hit && <Cross key={`hit${hitAt}`} kill={false} />}
        {kill && <Cross key={`kill${killAt}`} kill />}
        {list.map(
          (p) =>
            now - p.at < POP_MS && (
              <span
                key={p.id}
                className={p.kill ? "aw-pop aw-pop-kill" : "aw-pop"}
                data-aw={p.kill ? "kill-pop" : "hit-pop"}
                style={{ "--x": `${p.x}px`, "--y": `${p.y}px`, "--dx": `${p.dx}px`, "--dy": `${p.dy}px` } as CSSProperties}
                onAnimationEnd={() => drop(p.id)}
              >
                {p.text && <b>{p.text}</b>}
                <Skull size={p.kill ? 30 : 20} />
              </span>
            ),
        )}
      </div>
    </>
  );
}
