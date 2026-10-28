import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, ColyseusTestServer } from "@colyseus/testing";
import { digDurationSeconds, WORLD_SIZE, YIELD_PER_DIG } from "@chimp-arena/shared";
import type {
  DigErrorMessage,
  DigResultMessage,
  DigStartedMessage,
  GeneratedChunk,
} from "@chimp-arena/shared";
import appConfig from "../app.config";
import { MiningRoomState } from "./MiningRoom";

type State = InstanceType<typeof MiningRoomState>;
type TestClient = Awaited<ReturnType<ColyseusTestServer["connectTo"]>>;

/** Resolves with the next message of `type` this client receives. Register
 *  BEFORE sending whatever triggers it, so a fast reply can't be missed. */
function nextMessage<T>(client: TestClient, type: string): Promise<T> {
  return new Promise((resolve) => {
    const unsubscribe = client.onMessage(type, (payload: T) => {
      unsubscribe();
      resolve(payload);
    });
  });
}

/** Polls instead of a fixed sleep - state patches land on the room's own
 *  patch-rate cadence plus real (if local) network round-trips, so a bare
 *  delay is either flaky or wastefully long. Fails loudly if it never
 *  becomes true, rather than silently passing on a stale read. */
async function waitFor(check: () => boolean, timeoutMs = 2000, stepMs = 20): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  if (!check()) throw new Error(`waitFor() timed out after ${timeoutMs}ms`);
}

describe("MiningRoom (B3: movement + chunks, B4: real dig mechanics)", () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    colyseus = await boot(appConfig);
  });

  afterAll(async () => {
    await colyseus.shutdown();
  });

  // Players spawn at the world centre (MiningRoom.ts's onJoin), not (0,0) -
  // every assertion below is relative to that real spawn point.
  const SPAWN_X = WORLD_SIZE / 2;
  const SPAWN_Z = WORLD_SIZE / 2;

  it("two clients see each other's position update after a move", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);
    const client2 = await colyseus.connectTo(room);

    // Small enough to be legitimately reachable in the near-zero elapsed
    // time since join, under the same speed cap "rejects far beyond the
    // speed cap" below deliberately violates - this test is about sync of
    // an *accepted* move, not about re-testing rejection.
    const targetX = SPAWN_X + 0.3;
    const targetZ = SPAWN_Z + 0.2;
    client1.send("move", { x: targetX, z: targetZ });

    // toBeCloseTo, not toBe: position fields are wire-encoded as float32
    // (the right call for a real-time game - half the bytes of float64), so
    // a round-tripped value only approximates what was sent. At spawn's
    // ~512 magnitude float32's own rounding error is ~6e-5 - bigger than
    // the 1e-5 tolerance this test used back when positions started near
    // zero, which would never pass at the real scale. 1e-3 comfortably
    // clears that error with room to spare.
    await waitFor(() => {
      const p = client2.state.players.get(client1.sessionId);
      return p != null && Math.abs(p.x - targetX) < 1e-3;
    });
    const seenByClient2 = client2.state.players.get(client1.sessionId);
    expect(seenByClient2?.x).toBeCloseTo(targetX, 2);
    expect(seenByClient2?.z).toBeCloseTo(targetZ, 2);
  });

  it("rejects a move far beyond the speed cap", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);
    const serverRoom = colyseus.getRoomById<State>(room.roomId);

    // Nowhere near reachable in the time since joining, regardless of speed cap.
    client1.send("move", { x: 9999, z: 9999 });
    await new Promise((resolve) => setTimeout(resolve, 200)); // give a rejected move a chance to (wrongly) land

    const player = serverRoom.state.players.get(client1.sessionId);
    expect(player!.x).toBe(SPAWN_X);
    expect(player!.z).toBe(SPAWN_Z);
  });

  it("rejects a move outside world bounds", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);
    const serverRoom = colyseus.getRoomById<State>(room.roomId);

    client1.send("move", { x: -5, z: 0 });
    await new Promise((resolve) => setTimeout(resolve, 200));

    const player = serverRoom.state.players.get(client1.sessionId);
    expect(player!.x).toBe(SPAWN_X);
  });

  it("returns the requested chunk, request/response", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);

    const chunkPromise = new Promise<GeneratedChunk>((resolve) => {
      client1.onMessage("chunk", resolve);
    });
    client1.send("request_chunk", { cx: 0, cy: 0 });
    const chunk = await chunkPromise;

    expect(chunk.cx).toBe(0);
    expect(chunk.cy).toBe(0);
    expect(Array.isArray(chunk.deposits)).toBe(true);
  });

  it("B4: completes a dig only after the real required wait, with a correct result", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);
    const serverRoom = colyseus.getRoomById<State>(room.roomId);

    const chunkPromise = new Promise<GeneratedChunk>((resolve) => client1.onMessage("chunk", resolve));
    client1.send("request_chunk", { cx: 0, cy: 0 });
    const chunk = await chunkPromise;
    const deposit = chunk.deposits[0];

    // Teleport directly via server state - this test is about dig timing,
    // not re-proving the movement speed cap already covered above.
    const player = serverRoom.state.players.get(client1.sessionId)!;
    player.x = deposit.x;
    player.z = deposit.z;

    const startedPromise = nextMessage<DigStartedMessage>(client1, "dig_started");
    client1.send("dig_start", { depositId: deposit.id });
    const started = await startedPromise;
    expect(started.depositId).toBe(deposit.id);
    expect(started.seconds).toBeCloseTo(digDurationSeconds(deposit.kind, 0), 6);

    // Times the claim off the server's own ack, exactly like the real
    // client does - not off a locally computed guess.
    const resultPromise = nextMessage<DigResultMessage>(client1, "dig_result");
    await new Promise((resolve) => setTimeout(resolve, started.seconds * 1000 + 50));
    client1.send("dig_claim", { depositId: deposit.id });

    const result = await resultPromise;
    expect(result.depositId).toBe(deposit.id);
    expect(result.kind).toBe(deposit.kind);
    expect(result.amount).toBe(YIELD_PER_DIG);
    expect(result.extractedTotal).toBe(YIELD_PER_DIG);
  });

  it("B4: a second player's dig on an already-worked deposit gets the server's longer wait, not a stale one", async () => {
    // The bug this guards against: a client computing its own wait from its
    // own dig history would claim too early here and hang forever, since it
    // never saw player 1's extraction.
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);
    const client2 = await colyseus.connectTo(room);
    const serverRoom = colyseus.getRoomById<State>(room.roomId);

    const chunkPromise = nextMessage<GeneratedChunk>(client1, "chunk");
    client1.send("request_chunk", { cx: 0, cy: 0 });
    const deposit = (await chunkPromise).deposits[0];

    for (const c of [client1, client2]) {
      const p = serverRoom.state.players.get(c.sessionId)!;
      p.x = deposit.x;
      p.z = deposit.z;
    }

    const firstStarted = nextMessage<DigStartedMessage>(client1, "dig_started");
    client1.send("dig_start", { depositId: deposit.id });
    const { seconds: firstSeconds } = await firstStarted;
    const firstResult = nextMessage<DigResultMessage>(client1, "dig_result");
    await new Promise((resolve) => setTimeout(resolve, firstSeconds * 1000 + 50));
    client1.send("dig_claim", { depositId: deposit.id });
    await firstResult;

    const secondStarted = nextMessage<DigStartedMessage>(client2, "dig_started");
    client2.send("dig_start", { depositId: deposit.id });
    const { seconds: secondSeconds } = await secondStarted;

    expect(secondSeconds).toBeCloseTo(digDurationSeconds(deposit.kind, YIELD_PER_DIG), 6);
    expect(secondSeconds).toBeGreaterThan(firstSeconds);
  });

  it("B4: rejects a claim sent before enough real time has passed", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);
    const serverRoom = colyseus.getRoomById<State>(room.roomId);

    const chunkPromise = new Promise<GeneratedChunk>((resolve) => client1.onMessage("chunk", resolve));
    client1.send("request_chunk", { cx: 0, cy: 0 });
    const chunk = await chunkPromise;
    const deposit = chunk.deposits[0];

    const player = serverRoom.state.players.get(client1.sessionId)!;
    player.x = deposit.x;
    player.z = deposit.z;

    let gotResult = false;
    client1.onMessage("dig_result", () => {
      gotResult = true;
    });

    const errorPromise = nextMessage<DigErrorMessage>(client1, "dig_error");
    client1.send("dig_start", { depositId: deposit.id });
    client1.send("dig_claim", { depositId: deposit.id }); // immediately - too soon

    // Rejected out loud, not silently.
    const error = await errorPromise;
    expect(error).toEqual({ depositId: deposit.id, reason: "not_ready" });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(gotResult).toBe(false);
  });

  it("B4: rejects dig_start for a deposit too far from the player", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);

    // Chunk (0,0) - the player spawns at the world centre, nowhere near this
    // chunk, so every deposit here is out of DIG_RANGE_METERS regardless of
    // this chunk's random layout. Still picks the farthest-within-the-chunk
    // one anyway, for the largest possible margin.
    const chunkPromise = new Promise<GeneratedChunk>((resolve) => client1.onMessage("chunk", resolve));
    client1.send("request_chunk", { cx: 0, cy: 0 });
    const chunk = await chunkPromise;
    const deposit = [...chunk.deposits].sort(
      (a, b) => b.x * b.x + b.z * b.z - (a.x * a.x + a.z * a.z),
    )[0];

    let gotResult = false;
    client1.onMessage("dig_result", () => {
      gotResult = true;
    });

    const errorPromise = nextMessage<DigErrorMessage>(client1, "dig_error");
    client1.send("dig_start", { depositId: deposit.id });
    const error = await errorPromise;
    expect(error).toEqual({ depositId: deposit.id, reason: "out_of_range" });

    client1.send("dig_claim", { depositId: deposit.id });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(gotResult).toBe(false);
  });

  it("removes a player from state on leave, while the room stays alive for others", async () => {
    const room = await colyseus.createRoom("mining");
    const client1 = await colyseus.connectTo(room);
    const client2 = await colyseus.connectTo(room); // keeps the room from auto-disposing
    const sessionId = client1.sessionId;
    const serverRoom = colyseus.getRoomById<State>(room.roomId);

    await client1.leave();
    await waitFor(() => !serverRoom.state.players.has(sessionId));

    expect(serverRoom.state.players.has(sessionId)).toBe(false);
    expect(serverRoom.state.players.has(client2.sessionId)).toBe(true);
  });
});
