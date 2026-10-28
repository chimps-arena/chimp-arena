/**
 * B3 - the first real multiplayer room: player schema, join/leave, movement
 * validation (speed cap + world bounds), and minimal chunk loading on spawn
 * (the full interest-management/subscription-radius version is B5 - this
 * just proves a player gets *a* chunk, not the whole-world-at-once problem
 * B5 solves).
 *
 * B4 adds real dig mechanics on top: "dig_start" then "dig_claim" (see
 * shared/messages.ts's DigStartMessage) rather than a single message,
 * because a dig takes real time (shared/mining.ts's digDurationSeconds,
 * driven by the deposit's own hardness curve) and the server enforces that
 * wait itself - a claim sent too soon after its matching start is rejected,
 * same spirit as the movement speed-cap below.
 *
 * Movement is never trusted at face value - every "move" message is checked
 * against how far the player could plausibly have travelled since their
 * last accepted move, the same "server tracks the real progression, not a
 * single self-reported number" principle the mining permit's proof-of-
 * progress pings already use elsewhere in this project.
 *
 * Chunk loading is request/response ("request_chunk" -> "chunk"), not a
 * push on join - a client that sends a message only after it has attached
 * its own handlers can never race a server message sent before those
 * handlers existed, and real players will need to request many chunks as
 * they move anyway, not just once at spawn.
 */
import { Client, Room } from "@colyseus/core";
import {
  CHUNK_SIZE,
  DIG_RANGE_METERS,
  digDurationSeconds,
  generateChunk,
  inWorldBounds,
  MAX_SPEED_MPS,
  MiningRoomState,
  Player,
  WORLD_SIZE,
  YIELD_PER_DIG,
  type DepositKind,
} from "@chimp-arena/shared";
import type {
  DigErrorMessage,
  DigErrorReason,
  DigResultMessage,
  DigStartedMessage,
  DigStartMessage,
  MoveMessage,
  RequestChunkMessage,
} from "@chimp-arena/shared";

export { MiningRoomState, Player };

/** Per-player last-accepted-move timestamp, for the speed-cap check below.
 *  Keyed on the player schema instance itself, not sessionId - cleared
 *  automatically with the player on leave since nothing else holds a
 *  reference to a stale entry. */
const lastMoveAt = new WeakMap<InstanceType<typeof Player>, number>();

const WORLD_SEED = 1234; // placeholder - real per-world seeding is a later (persistence) task.
const GEN_VERSION = 1;

interface ResolvedDeposit {
  kind: DepositKind;
  /** World-space (not chunk-local) position, for the player-distance check. */
  worldX: number;
  worldZ: number;
}

/** A deposit id is "{cx}_{cy}_{index}" (see shared/generateChunk.ts) - that's
 *  enough to regenerate the one chunk it lives in and look it up, so the
 *  server never has to store every chunk it's ever handed out just to later
 *  validate a dig against one. Returns null for a malformed or nonexistent
 *  id instead of throwing - callers just treat that as "not a real deposit". */
function resolveDeposit(depositId: string): ResolvedDeposit | null {
  const parts = depositId.split("_");
  if (parts.length !== 3) return null;
  const cx = Number(parts[0]);
  const cy = Number(parts[1]);
  if (!Number.isInteger(cx) || !Number.isInteger(cy)) return null;

  const chunk = generateChunk(WORLD_SEED, GEN_VERSION, cx, cy);
  const deposit = chunk.deposits.find((d) => d.id === depositId);
  if (!deposit) return null;

  return { kind: deposit.kind, worldX: cx * CHUNK_SIZE + deposit.x, worldZ: cy * CHUNK_SIZE + deposit.z };
}

export class MiningRoom extends Room<{ state: InstanceType<typeof MiningRoomState> }> {
  /** Cumulative extraction per deposit id, shared across every player - a
   *  deposit's own history, not any one player's (see deposits.ts). Scoped
   *  to this room instance (not module-level) so separate rooms, including
   *  separate test cases that each spin up their own room, don't bleed
   *  world state into each other. */
  private extractedByDeposit = new Map<string, number>();

  /** The one in-flight dig per session, keyed by sessionId - a fresh
   *  dig_start simply replaces whatever was there before. */
  private activeDigs = new Map<string, { depositId: string; startedAt: number; requiredSeconds: number }>();

  onCreate(): void {
    this.state = new MiningRoomState();

    this.onMessage("move", (client, message: MoveMessage) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (typeof message?.x !== "number" || typeof message?.z !== "number") return;

      if (!inWorldBounds(message.x, message.z)) return;

      const now = Date.now();
      const lastAt = lastMoveAt.get(player) ?? now;
      const elapsedSec = Math.max(0, (now - lastAt) / 1000);
      const maxDist = MAX_SPEED_MPS * elapsedSec + 0.5; // small slack for tick/network jitter
      const dx = message.x - player.x;
      const dz = message.z - player.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist > maxDist) return; // too far, too fast - reject silently, same position stands

      player.x = message.x;
      player.z = message.z;
      lastMoveAt.set(player, now);
    });

    this.onMessage("request_chunk", (client, message: RequestChunkMessage) => {
      if (typeof message?.cx !== "number" || typeof message?.cy !== "number") return;
      client.send("chunk", generateChunk(WORLD_SEED, GEN_VERSION, message.cx, message.cy));
    });

    this.onMessage("dig_start", (client, message: DigStartMessage) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (typeof message?.depositId !== "string") return;

      const fail = (reason: DigErrorReason) => {
        const error: DigErrorMessage = { depositId: message.depositId, reason };
        client.send("dig_error", error);
      };

      const deposit = resolveDeposit(message.depositId);
      if (!deposit) return fail("unknown_deposit");

      const dx = deposit.worldX - player.x;
      const dz = deposit.worldZ - player.z;
      if (Math.sqrt(dx * dx + dz * dz) > DIG_RANGE_METERS) return fail("out_of_range");

      // The required wait is snapshotted here, not recomputed at claim time:
      // if another player finishes a dig on this deposit in the meantime,
      // the cost we already promised this client must not move under it.
      const extractedSoFar = this.extractedByDeposit.get(message.depositId) ?? 0;
      const seconds = digDurationSeconds(deposit.kind, extractedSoFar);

      // Replaces any previous in-flight dig for this session - starting a
      // new one abandons the old timer, nothing to clean up.
      this.activeDigs.set(client.sessionId, {
        depositId: message.depositId,
        startedAt: Date.now(),
        requiredSeconds: seconds,
      });

      const started: DigStartedMessage = { depositId: message.depositId, seconds };
      client.send("dig_started", started);
    });

    this.onMessage("dig_claim", (client, message: DigStartMessage) => {
      if (typeof message?.depositId !== "string") return;
      const fail = (reason: DigErrorReason) => {
        const error: DigErrorMessage = { depositId: message.depositId, reason };
        client.send("dig_error", error);
      };

      const active = this.activeDigs.get(client.sessionId);
      if (!active || active.depositId !== message.depositId) return fail("not_digging");

      const deposit = resolveDeposit(message.depositId);
      if (!deposit) return fail("unknown_deposit");

      const elapsedSeconds = (Date.now() - active.startedAt) / 1000;
      // Too soon - the dig stays active, so a later claim can still succeed.
      if (elapsedSeconds < active.requiredSeconds) return fail("not_ready");

      const extractedSoFar = this.extractedByDeposit.get(message.depositId) ?? 0;

      this.activeDigs.delete(client.sessionId);
      const extractedTotal = extractedSoFar + YIELD_PER_DIG;
      this.extractedByDeposit.set(message.depositId, extractedTotal);

      const result: DigResultMessage = {
        depositId: message.depositId,
        kind: deposit.kind,
        amount: YIELD_PER_DIG,
        extractedTotal,
      };
      client.send("dig_result", result);
    });
  }

  onJoin(client: Client): void {
    const player = new Player();
    // World centre, not the schema's (0,0) default - that's the far corner
    // of a single zone (Astroworld Core), so every zone border sits a long
    // walk away in only one direction. Spawning centred puts a different
    // zone within a short walk in every direction instead.
    player.x = WORLD_SIZE / 2;
    player.z = WORLD_SIZE / 2;
    this.state.players.set(client.sessionId, player);
    lastMoveAt.set(player, Date.now());
  }

  onLeave(client: Client): void {
    this.state.players.delete(client.sessionId);
    this.activeDigs.delete(client.sessionId);
  }
}
