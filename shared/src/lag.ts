/**
 * Lag compensation: where a player was a moment ago.
 *
 * A shooter aims at what their screen shows, which is the past: the
 * target's position took time to reach them and their shot takes time to
 * reach the server. Checking the shot against where the target is NOW makes
 * on-target shots at moving players miss. So the server keeps a short
 * history of every player's positions and checks each shot against where
 * the target was when the shooter pulled the trigger.
 */

export interface PosSample {
  /** Server time, ms. */
  t: number;
  x: number;
  /** Feet above the ground (a jump). */
  y: number;
  z: number;
  crouch: boolean;
}

/** How much history is kept per player. */
export const HISTORY_MS = 1000;
/** A shot is never rewound further than this, however slow the shooter's connection claims to be. */
export const MAX_REWIND_MS = 250;
/** How far behind the server other players are drawn on a client (state patches + smoothing). */
export const VIEW_DELAY_MS = 100;

/** How far back to look for a shooter with this round-trip time. 0 = not measured yet: no rewind. */
export function rewindFor(rttMs: number): number {
  if (!(rttMs > 0)) return 0;
  return Math.min(MAX_REWIND_MS, rttMs + VIEW_DELAY_MS);
}

/** Add a sample and drop what is older than HISTORY_MS (always keeping one older sample to interpolate from). */
export function recordSample(history: PosSample[], sample: PosSample): void {
  history.push(sample);
  const cutoff = sample.t - HISTORY_MS;
  let drop = 0;
  while (drop < history.length - 1 && history[drop + 1].t <= cutoff) drop++;
  if (drop > 0) history.splice(0, drop);
}

/**
 * Where the player was at time `t`: between the two samples around it, the
 * oldest sample if `t` is before the history, the newest if after. Null with
 * no history.
 */
export function positionAt(history: readonly PosSample[], t: number): Omit<PosSample, "t"> | null {
  const n = history.length;
  if (n === 0) return null;
  if (t <= history[0].t) return history[0];
  const last = history[n - 1];
  if (t >= last.t) return last;
  for (let i = n - 1; i > 0; i--) {
    const a = history[i - 1];
    const b = history[i];
    if (t < a.t) continue;
    const span = b.t - a.t;
    const k = span > 0 ? (t - a.t) / span : 1;
    return {
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      z: a.z + (b.z - a.z) * k,
      // Standing is the bigger target: in between, count the stance they were moving into.
      crouch: k < 0.5 ? a.crouch : b.crouch,
    };
  }
  return last;
}
