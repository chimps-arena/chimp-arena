/**
 * Colyseus room message shapes shared by client and server (B2/B3). Keeping
 * these here, not duplicated in each app, is the whole point of this
 * package - a change to a message shape is one pull request Dee reviews,
 * not a client/server drift bug waiting to happen.
 */
import type { DepositKind } from "./deposits";

/** Client -> server: move intent. Server validates speed cap and world bounds (B3). */
export interface MoveMessage {
  x: number;
  z: number;
}

/** Client -> server: ask for one chunk's generated content. Request/response,
 *  not a push on join - see MiningRoom's own note on why. */
export interface RequestChunkMessage {
  cx: number;
  cy: number;
}

/** Client -> server: same shape for both "dig_start" (begin digging this
 *  deposit - server checks it's real and in range) and "dig_claim" (I've
 *  waited, pay out the result - server checks enough real time actually
 *  passed since the matching dig_start, see shared/mining.ts's
 *  digDurationSeconds). Server validates the claimed position against its
 *  own record of where that player actually is (B4). */
export interface DigStartMessage {
  depositId: string;
}

/** Server -> client: a dig_start was accepted. `seconds` is the server's own
 *  required wait for THIS deposit's current extraction total - the client
 *  must time its dig_claim off this, not its own local history, since other
 *  players digging the same deposit raise the cost without this client ever
 *  hearing about it. */
export interface DigStartedMessage {
  depositId: string;
  seconds: number;
}

export type DigErrorReason = "unknown_deposit" | "out_of_range" | "not_digging" | "not_ready";

/** Server -> client: a dig_start or dig_claim was rejected, and why - so a
 *  rejected action is never just silence on the client. */
export interface DigErrorMessage {
  depositId: string;
  reason: DigErrorReason;
}

/** Server -> client: the outcome of a dig, after the server's own timer/cooldown
 *  and hardness check (B4) - never trust a client-reported yield. */
export interface DigResultMessage {
  depositId: string;
  kind: DepositKind;
  amount: number;
  /** Cumulative extracted from this deposit after this dig - feeds hardnessAt(). */
  extractedTotal: number;
}
