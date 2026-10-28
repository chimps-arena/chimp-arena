/**
 * Dig mechanics shared by client (prediction/progress UI, once one exists)
 * and server (B4's actual validation) - one source of truth, same
 * principle as movement.ts's MAX_SPEED_MPS.
 *
 * All numbers here are placeholders pending real playtesting/founder
 * tuning, same as every other economy number in this project so far.
 */
import { hardnessAt, type DepositKind } from "./deposits";

/** Real seconds one unit of hardness takes to dig. */
export const DIG_SECONDS_PER_HARDNESS = 1;

/** Fixed yield per completed dig, regardless of hardness - hardness makes a
 *  dig take longer, not produce less, matching deposits.ts's own framing
 *  (a deposit becomes uneconomical through time cost, not a shrinking
 *  payout). */
export const YIELD_PER_DIG = 1;

/** Max distance (metres) between a player and a deposit to start digging it. */
export const DIG_RANGE_METERS = 5;

/** How many real seconds a dig on this deposit (at its current cumulative
 *  extraction) requires before a claim for it can be accepted. */
export function digDurationSeconds(kind: DepositKind, extractedSoFar: number): number {
  return hardnessAt(kind, extractedSoFar) * DIG_SECONDS_PER_HARDNESS;
}
