import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { boot, ColyseusTestServer } from "@colyseus/testing";
import {
  ARENA,
  ARENA_BOTS,
  ARENA_MATCH,
  ARENA_READY,
  arenaMatchCovers,
  arenaPieces,
  arenaSpawns,
  FIRE_INTERVAL_MS,
  insideCover,
  MAX_HP,
  onArenaFloor,
  passClaims,
  readMatchReport,
  REPORT_SIGNATURE_HEADER,
  reportSigningText,
  SHOT_DAMAGE,
  type ArenaMatchEnd,
  type ArenaMatchReport,
  type HubKillBroadcast,
  type HubShotBroadcast,
} from "@chimp-arena/shared";
import appConfig from "../app.config";
import { setPassPublicKey } from "../pass";
import { setReportTarget } from "../report";
import { ArenaRoom } from "./ArenaRoom";
import { HubRoomState } from "./HubRoom";

type State = InstanceType<typeof HubRoomState>;

async function waitFor(check: () => boolean, timeoutMs = 4000, stepMs = 20): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  if (!check()) throw new Error(`waitFor() timed out after ${timeoutMs}ms`);
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A shot from one player's chest straight at another's. */
function aimAt(from: { x: number; z: number }, to: { x: number; z: number }) {
  const o = { x: from.x, y: 1.4, z: from.z };
  return { o, d: { x: to.x - from.x, y: 0, z: to.z - from.z } };
}

describe("ArenaRoom (Arena matches)", () => {
  let colyseus: ColyseusTestServer;
  const real = { ...ArenaRoom.timings };
  const realFill = ArenaRoom.botFill;

  beforeAll(async () => {
    colyseus = await boot(appConfig);
  });
  afterAll(async () => {
    ArenaRoom.timings = real;
    ArenaRoom.botFill = realFill;
    await colyseus.shutdown();
  });
  beforeEach(() => {
    ArenaRoom.timings = { countdownMs: 400, liveMs: 60_000, resultsMs: 600, respawnMs: 300, loadShieldMs: 0 };
    // These are the rules between real players: no bots in the ring.
    ArenaRoom.botFill = 0;
  });

  it("waits for two fighters, counts down, then goes live with everyone at a spawn", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, { name: "Ace" });
    await sleep(450);
    expect(server.state.phase).toBe("waiting"); // one fighter is not a match

    const b = await colyseus.connectTo(room, { name: "Bolt" });
    await waitFor(() => server.state.phase === "countdown");
    await waitFor(() => server.state.phase === "live");
    expect(server.state.killTarget).toBe(ARENA_MATCH.killTarget);

    const spawns = arenaSpawns();
    for (const id of [a.sessionId, b.sessionId]) {
      const p = server.state.players.get(id)!;
      expect(spawns.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 0.01)).toBe(true);
      expect(p.hp).toBe(MAX_HP);
    }
  });

  it("holsters weapons until the match is live", async () => {
    ArenaRoom.timings = { countdownMs: 1500, liveMs: 60_000, resultsMs: 600, respawnMs: 300, loadShieldMs: 0 };
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, { name: "Ace" });
    const b = await colyseus.connectTo(room, { name: "Bolt" });
    const shots: HubShotBroadcast[] = [];
    b.onMessage("shot", (s: HubShotBroadcast) => shots.push(s));
    await waitFor(() => server.state.phase === "countdown");

    const pa = server.state.players.get(a.sessionId)!;
    const pb = server.state.players.get(b.sessionId)!;
    a.send("shoot", aimAt(pa, pb));
    await sleep(300);
    expect(shots).toHaveLength(0);
    expect(pb.hp).toBe(MAX_HP);
  });

  it("scores kills, brings the victim back, and ends the match at the kill target with a winner", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, { name: "Ace" });
    const b = await colyseus.connectTo(room, { name: "Bolt" });
    await waitFor(() => server.state.phase === "live");

    const pa = server.state.players.get(a.sessionId)!;
    const pb = server.state.players.get(b.sessionId)!;
    // Move both into the open, face to face near a spawn, clear of all cover.
    const [s0] = arenaSpawns();
    const toMid = { x: (ARENA.x - s0.x) / Math.hypot(ARENA.x - s0.x, ARENA.z - s0.z), z: (ARENA.z - s0.z) / Math.hypot(ARENA.x - s0.x, ARENA.z - s0.z) };
    const side = { x: toMid.z, z: -toMid.x };
    const spotA = { x: s0.x + side.x * 3, z: s0.z + side.z * 3 };
    const spotB = { x: s0.x - side.x * 3, z: s0.z - side.z * 3 };

    const shotsToKill = Math.ceil(MAX_HP / SHOT_DAMAGE);
    // One kill short of the target, so the next kill ends the match.
    pa.kills = ARENA_MATCH.killTarget - 1;
    pa.x = spotA.x;
    pa.z = spotA.z;
    pb.x = spotB.x;
    pb.z = spotB.z;

    for (let i = 0; i < shotsToKill; i++) {
      a.send("shoot", aimAt(spotA, spotB));
      await sleep(FIRE_INTERVAL_MS + 30);
    }
    await waitFor(() => server.state.phase === "results");
    expect(pa.kills).toBe(ARENA_MATCH.killTarget);
    expect(pb.deaths).toBe(1);
    expect(server.state.winner).toBe("Ace");
    // The victim comes back even though the match is over...
    await waitFor(() => pb.alive);
    // ...and a new match starts by itself with clean scores.
    await waitFor(() => server.state.phase === "countdown");
    expect(pa.kills).toBe(0);
    expect(server.state.winner).toBe("");
  });

  it("keeps fighters on the floor and out of cover", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, { name: "Ace" });
    await sleep(100);
    const pa = server.state.players.get(a.sessionId)!;

    // Put Ace next to the wall, then try to step through it.
    pa.x = ARENA.x;
    pa.z = ARENA.z + ARENA.radius - 1.2;
    await sleep(200);
    a.send("move", { x: ARENA.x, z: ARENA.z + ARENA.radius + 0.5, ry: 0 });
    await sleep(150);
    expect(pa.z).toBeCloseTo(ARENA.z + ARENA.radius - 1.2);

    // And next to a pillar, then try to walk into its middle.
    const pillar = arenaPieces().find((p) => p.kind === "pillar")!;
    pa.x = pillar.x + 2.2;
    pa.z = pillar.z;
    await sleep(300);
    a.send("move", { x: pillar.x + 0.2, z: pillar.z, ry: 0 });
    await sleep(150);
    expect(pa.x).toBeCloseTo(pillar.x + 2.2);

    // A normal step in the open still works.
    a.send("move", { x: pillar.x + 2.6, z: pillar.z, ry: 0 });
    await waitFor(() => Math.abs(pa.x - (pillar.x + 2.6)) < 1e-6);
  });

  it("gives the ninth player and anyone who asks to watch a spectator's place, with no body in the ring", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const fighters = [];
    for (let i = 0; i < ARENA_MATCH.maxFighters; i++) fighters.push(await colyseus.connectTo(room, { name: `F${i}` }));
    const ninth = await colyseus.connectTo(room, { name: "Ninth" });
    const viewer = await colyseus.connectTo(room, { name: "Caster", spectate: true });
    await sleep(100);
    expect(server.state.players.size).toBe(ARENA_MATCH.maxFighters);
    expect(server.state.players.has(ninth.sessionId)).toBe(false);
    expect(server.state.players.has(viewer.sessionId)).toBe(false);

    // Spectators cannot shoot.
    const shots: HubShotBroadcast[] = [];
    fighters[0].onMessage("shot", (s: HubShotBroadcast) => shots.push(s));
    await waitFor(() => server.state.phase === "live");
    viewer.send("shoot", { o: { x: ARENA.x, y: 1.4, z: ARENA.z + 30 }, d: { x: 0, y: 0, z: 1 } });
    await sleep(150);
    expect(shots).toHaveLength(0);

    // A fighter leaves: the one waiting to fight gets the place at the next match, the caster never does.
    await fighters[7].leave();
    await waitFor(() => server.state.players.size === ARENA_MATCH.maxFighters - 1);
    server.state.players.get(fighters[0].sessionId)!.kills = ARENA_MATCH.killTarget;
    await waitFor(() => server.state.phase === "results");
    await waitFor(() => server.state.players.has(ninth.sessionId), 5000);
    expect(server.state.players.has(viewer.sessionId)).toBe(false);
    expect(server.state.players.size).toBe(ARENA_MATCH.maxFighters);
  });

  /** A match that is live, with Ace out in the open three metres from a third fighter who has only just joined. */
  async function lateArrival(shieldMs = 8000) {
    ArenaRoom.timings = { countdownMs: 300, liveMs: 60_000, resultsMs: 600, respawnMs: 300, loadShieldMs: shieldMs };
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, { name: "Ace" });
    await colyseus.connectTo(room, { name: "Bolt" });
    await waitFor(() => server.state.phase === "live");
    const c = await colyseus.connectTo(room, { name: "Late" });
    await waitFor(() => server.state.players.has(c.sessionId));
    const pa = server.state.players.get(a.sessionId)!;
    const pc = server.state.players.get(c.sessionId)!;
    // Ace stands between the newcomer and the middle of the ring: open sand, nothing in the way.
    const far = Math.hypot(ARENA.x - pc.x, ARENA.z - pc.z);
    pa.x = pc.x + ((ARENA.x - pc.x) / far) * 3;
    pa.z = pc.z + ((ARENA.z - pc.z) / far) * 3;
    const shots: HubShotBroadcast[] = [];
    a.onMessage("shot", (s: HubShotBroadcast) => shots.push(s));
    const shootLate = async () => {
      a.send("shoot", aimAt(pa, pc));
      await sleep(FIRE_INTERVAL_MS + 40);
    };
    return { a, c, pa, pc, shots, shootLate };
  }

  it("lets nobody hurt a fighter whose match is still loading, until their game says it is on screen", async () => {
    const { c, pc, shots, shootLate } = await lateArrival();
    // The room says in its state that it shields: the game only tells a room that does (an older one would drop it for the message).
    await waitFor(() => (c.state as { shieldMs?: number }).shieldMs === 8000);
    await shootLate();
    await shootLate();
    expect(pc.hp).toBe(MAX_HP);
    // The shots are drawn for everyone, and none of them counts as a hit.
    await waitFor(() => shots.length === 2);
    expect(shots.every((s) => s.hit === null)).toBe(true);

    // The loading screen lifts: a moment's grace to look around, and then they can be hit.
    c.send(ARENA_READY);
    await sleep(200);
    await shootLate();
    expect(pc.hp).toBe(MAX_HP);
    await sleep(ARENA_MATCH.readyGraceMs);
    await shootLate();
    expect(pc.hp).toBe(MAX_HP - SHOT_DAMAGE);
  });

  it("ends the loading shield the moment that fighter fires or walks off", async () => {
    const first = await lateArrival();
    // Firing: they are plainly playing.
    first.c.send("shoot", aimAt(first.pc, first.pa));
    await sleep(FIRE_INTERVAL_MS + 40);
    await first.shootLate();
    expect(first.pc.hp).toBe(MAX_HP - SHOT_DAMAGE);

    // Walking: further than the leash from where the room put them.
    const second = await lateArrival();
    const away = Math.hypot(second.pc.x - second.pa.x, second.pc.z - second.pa.z);
    second.pc.x += ((second.pc.x - second.pa.x) / away) * (ARENA_MATCH.shieldLeash + 0.5);
    second.pc.z += ((second.pc.z - second.pa.z) / away) * (ARENA_MATCH.shieldLeash + 0.5);
    await second.shootLate();
    expect(second.pc.hp).toBe(MAX_HP - SHOT_DAMAGE);
  });

  it("ends the loading shield by itself when that fighter's game never says it is ready", async () => {
    const { pc, shootLate } = await lateArrival(700);
    await shootLate();
    expect(pc.hp).toBe(MAX_HP);
    await sleep(700);
    await shootLate();
    expect(pc.hp).toBe(MAX_HP - SHOT_DAMAGE);
  });

  it("refuses rovers", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, { name: "Ace" });
    a.send("mode", { mode: "rover" });
    await sleep(150);
    expect(server.state.players.get(a.sessionId)!.mode).toBe("walk");
  });
});

describe("ArenaRoom with bots", () => {
  let colyseus: ColyseusTestServer;
  const real = { ...ArenaRoom.timings };
  const realFill = ArenaRoom.botFill;

  beforeAll(async () => {
    colyseus = await boot(appConfig);
  });
  afterAll(async () => {
    ArenaRoom.timings = real;
    ArenaRoom.botFill = realFill;
    await colyseus.shutdown();
  });
  beforeEach(() => {
    ArenaRoom.timings = { countdownMs: 400, liveMs: 60_000, resultsMs: 600, respawnMs: 300, loadShieldMs: 0 };
    ArenaRoom.botFill = ARENA_BOTS.fill;
  });

  const bots = (state: State) => [...state.players.values()].filter((p) => p.bot);
  const people = (state: State) => [...state.players.values()].filter((p) => !p.bot);

  it("starts a match for one real player: bots fill the ring, each a different roster character, marked as a bot", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    await colyseus.connectTo(room, { name: "Solo" });
    await waitFor(() => server.state.players.size === ARENA_BOTS.fill);
    await waitFor(() => server.state.phase === "live");

    expect(people(server.state)).toHaveLength(1);
    const them = bots(server.state);
    expect(them).toHaveLength(ARENA_BOTS.fill - 1);
    expect(new Set(them.map((b) => b.skin)).size).toBe(them.length);
    for (const b of them) expect(b.name.length).toBeGreaterThan(0);
    // The ring never goes over its size.
    await sleep(600);
    expect(server.state.players.size).toBe(ARENA_BOTS.fill);
  });

  it("gives a bot's place to each real player who arrives, and bots never push the ring past eight", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const joined = [await colyseus.connectTo(room, { name: "P0" })];
    await waitFor(() => server.state.players.size === ARENA_BOTS.fill);

    for (let i = 1; i < ARENA_MATCH.maxFighters; i++) {
      joined.push(await colyseus.connectTo(room, { name: `P${i}` }));
      await waitFor(() => people(server.state).length === i + 1);
      await waitFor(() => bots(server.state).length === Math.max(0, ARENA_BOTS.fill - (i + 1)));
      expect(server.state.players.size).toBeLessThanOrEqual(ARENA_MATCH.maxFighters);
    }
    expect(bots(server.state)).toHaveLength(0);
    expect(people(server.state)).toHaveLength(ARENA_MATCH.maxFighters);

    // People leave: the bots come back.
    for (const c of joined.slice(3)) await c.leave();
    await waitFor(() => bots(server.state).length === ARENA_BOTS.fill - 3);
  });

  it("bots move, stay on the floor and out of cover, fight each other and score kills by the room's rules", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    // A spectator: bots alone put on a match for them.
    const viewer = await colyseus.connectTo(room, { name: "Caster", spectate: true });
    const shots: HubShotBroadcast[] = [];
    const kills: HubKillBroadcast[] = [];
    viewer.onMessage("shot", (s: HubShotBroadcast) => shots.push(s));
    viewer.onMessage("kill", (k: HubKillBroadcast) => kills.push(k));
    viewer.onMessage("ping", () => {});
    await waitFor(() => server.state.phase === "live");
    expect(server.state.players.has(viewer.sessionId)).toBe(false);

    const covers = arenaMatchCovers();
    const startAt = new Map([...server.state.players.entries()].map(([id, p]) => [id, { x: p.x, z: p.z }]));
    const lastShotAt = new Map<string, number>();
    const tooFast: number[] = [];
    const outOfBounds: string[] = [];
    const watch = setInterval(() => {
      server.state.players.forEach((p) => {
        if (!onArenaFloor(p.x, p.z) || insideCover(p.x, p.z, covers)) outOfBounds.push(`${p.name} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
      });
    }, 50);
    viewer.onMessage("shot", (s: HubShotBroadcast) => {
      const now = Date.now();
      const prev = lastShotAt.get(s.from);
      // Measured where the message lands, so allow for delivery jitter.
      if (prev !== undefined && now - prev < FIRE_INTERVAL_MS - 40) tooFast.push(now - prev);
      lastShotAt.set(s.from, now);
    });
    try {
      await waitFor(() => kills.length >= 2, 45_000, 100);
    } finally {
      clearInterval(watch);
    }
    expect(outOfBounds).toEqual([]);
    expect(shots.length).toBeGreaterThan(10);
    expect(shots.some((s) => s.hit)).toBe(true);
    expect(tooFast).toHaveLength(0);
    // Everyone left their spawn.
    let moved = 0;
    server.state.players.forEach((p, id) => {
      const from = startAt.get(id);
      if (from && Math.hypot(p.x - from.x, p.z - from.z) > 3) moved++;
    });
    expect(moved).toBeGreaterThan(0);
    // Kills are on the board, and the dead come back.
    let total = 0;
    server.state.players.forEach((p) => (total += p.kills));
    expect(total).toBeGreaterThanOrEqual(2);
    await waitFor(() => [...server.state.players.values()].every((p) => p.alive), 5000);
  }, 60_000);

  it("bots leave a fighter alone while that fighter's match is still loading", async () => {
    ArenaRoom.timings = { countdownMs: 300, liveMs: 60_000, resultsMs: 600, respawnMs: 300, loadShieldMs: 2500 };
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const me = await colyseus.connectTo(room, { name: "Solo" });
    await waitFor(() => server.state.phase === "live");
    const mine = server.state.players.get(me.sessionId)!;
    const minds = (server as unknown as { bots: Map<string, { targetId: string | null }> }).bots;
    // Standing still at the spawn with the shield up: no bot is after them, and nothing hurts them.
    for (let i = 0; i < 15; i++) {
      await sleep(100);
      expect([...minds.values()].some((m) => m.targetId === me.sessionId)).toBe(false);
    }
    expect(mine.hp).toBe(MAX_HP);
    expect(mine.deaths).toBe(0);
  });

  it("a real player's shots hurt a bot like anyone else", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    ArenaRoom.botFill = 2; // one real player, one bot
    const a = await colyseus.connectTo(room, { name: "Ace" });
    await waitFor(() => server.state.phase === "live");
    const pa = server.state.players.get(a.sessionId)!;
    const [botId, bot] = [...server.state.players.entries()].find(([, p]) => p.bot)!;

    const hits: HubShotBroadcast[] = [];
    a.onMessage("shot", (s: HubShotBroadcast) => {
      if (s.from === a.sessionId && s.hit) hits.push(s);
    });
    // Keep shooting at wherever the bot is until one lands (it moves, and cover may be in the way).
    await waitFor(() => {
      a.send("shoot", { o: { x: pa.x, y: 1.4, z: pa.z }, d: { x: bot.x - pa.x, y: 0, z: bot.z - pa.z } });
      return hits.length > 0;
    }, 20_000, FIRE_INTERVAL_MS + 20);
    expect(hits[0].hit).toBe(botId);
    expect(bot.hp).toBeLessThan(MAX_HP);
  }, 30_000);

  it("puts people together, and gives the ninth a match of their own instead of a place in line", async () => {
    ArenaRoom.botFill = ARENA_BOTS.fill;
    // Its own lane, so rooms left open by other tests are never picked.
    const lane = `door-${Date.now()}`;
    const first = await colyseus.sdk.joinOrCreate("arena", { name: "P1", lane });
    const rest = [];
    for (let i = 2; i <= ARENA_MATCH.maxFighters; i++) rest.push(await colyseus.sdk.joinOrCreate("arena", { name: `P${i}`, lane }));
    // All eight were put in the same room, each taking a bot's place.
    expect(new Set(rest.map((r) => r.roomId))).toEqual(new Set([first.roomId]));
    const server = colyseus.getRoomById<State>(first.roomId) as unknown as ArenaRoom;
    await waitFor(() => server.state.players.size === ARENA_MATCH.maxFighters && [...server.state.players.values()].every((p) => !p.bot));
    await waitFor(() => server.closed);
    await sleep(100);

    // The ring is full of real players: the next one starts a new match, with bots.
    const ninth = await colyseus.sdk.joinOrCreate("arena", { name: "P9", lane });
    expect(ninth.roomId).not.toBe(first.roomId);
    const second = colyseus.getRoomById<State>(ninth.roomId);
    await waitFor(() => second.state.players.size === ARENA_BOTS.fill);
    expect(second.state.players.get(ninth.sessionId)?.bot).toBe(false);

    // A place comes free in the first room: it opens again, and being the fuller room it is picked first.
    await rest[0].leave();
    await waitFor(() => !server.closed);
    await sleep(100);
    const tenth = await colyseus.sdk.joinOrCreate("arena", { name: "P10", lane });
    expect(tenth.roomId).toBe(first.roomId);
    // Full again, so off the list again. Off the list is not locked: someone who asks for this room by its id still gets in, to watch.
    await waitFor(() => server.closed);
    const watcher = await colyseus.sdk.joinById(first.roomId, { name: "Fan", spectate: true });
    await sleep(150);
    expect(server.state.players.has(watcher.sessionId)).toBe(false);
    expect(server.state.players.size).toBe(ARENA_MATCH.maxFighters);
    for (const r of [first, ...rest.slice(1), ninth, tenth, watcher]) await r.leave();
  });

  it("plays no bots when the fill is zero", async () => {
    ArenaRoom.botFill = 0;
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    await colyseus.connectTo(room, { name: "Solo" });
    await sleep(700);
    expect(server.state.players.size).toBe(1);
    expect(server.state.phase).toBe("waiting");
  });

  it("keeps the bots, and the match, while a place is held for a player whose connection dropped", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const solo = await colyseus.connectTo(room, { name: "Wifi Blip" });
    await waitFor(() => server.state.players.size === ARENA_BOTS.fill);
    await waitFor(() => server.state.phase === "live");

    await solo.leave(false); // connection lost, no goodbye
    await sleep(900);
    // Nobody is connected, but the place is held: the same fight is there to come back to.
    expect(server.state.players.has(solo.sessionId)).toBe(true);
    expect(bots(server.state)).toHaveLength(ARENA_BOTS.fill - 1);
    expect(server.state.phase).toBe("live");
  });
});

describe("ArenaRoom match results", () => {
  let colyseus: ColyseusTestServer;
  let site: Server;
  const real = { ...ArenaRoom.timings };
  const realFill = ArenaRoom.botFill;
  const keys = generateKeyPairSync("ed25519");
  const SECRET = "test-secret";
  const received: { signature: string; body: string }[] = [];

  /** A pass as the site signs it (lib/astroworld/pass.ts), with plain node crypto. */
  const passFor = (wallet: string, handle: string): string => {
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const data = `${b64({ alg: "EdDSA" })}.${b64(passClaims({ wallet, handle, level: 1, guest: false, crew: null }, Math.floor(Date.now() / 1000)))}`;
    return `${data}.${sign(null, Buffer.from(data), keys.privateKey).toString("base64url")}`;
  };

  beforeAll(async () => {
    colyseus = await boot(appConfig);
    setPassPublicKey(keys.publicKey);
    // Stands in for the site: keeps whatever the game server posts.
    site = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        received.push({ signature: String(req.headers[REPORT_SIGNATURE_HEADER] ?? ""), body });
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
      });
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  });
  afterAll(async () => {
    ArenaRoom.timings = real;
    ArenaRoom.botFill = realFill;
    setPassPublicKey(undefined);
    setReportTarget(undefined);
    await new Promise((resolve) => site.close(resolve));
    await colyseus.shutdown();
  });
  beforeEach(() => {
    ArenaRoom.timings = { countdownMs: 300, liveMs: 60_000, resultsMs: 600, respawnMs: 300, loadShieldMs: 0 };
    ArenaRoom.botFill = 0;
    received.length = 0;
    setReportTarget({ url: `http://127.0.0.1:${(site.address() as AddressInfo).port}/api/astroworld/matches`, secret: SECRET });
  });

  /** Two fighters; Ace gets the three kills in a row that end the match. */
  async function playMatch(aceOptions: Record<string, unknown>, boltOptions: Record<string, unknown>) {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, aceOptions);
    const b = await colyseus.connectTo(room, boltOptions);
    const ends: { a?: ArenaMatchEnd; b?: ArenaMatchEnd } = {};
    a.onMessage("matchEnd", (m: ArenaMatchEnd) => (ends.a = m));
    b.onMessage("matchEnd", (m: ArenaMatchEnd) => (ends.b = m));
    for (const c of [a, b]) for (const type of ["shot", "kill", "respawn", "pong", "chat"]) c.onMessage(type, () => {});
    await waitFor(() => server.state.phase === "live");

    const pa = server.state.players.get(a.sessionId)!;
    const pb = server.state.players.get(b.sessionId)!;
    const [s0] = arenaSpawns();
    const len = Math.hypot(ARENA.x - s0.x, ARENA.z - s0.z);
    const side = { x: (ARENA.z - s0.z) / len, z: -(ARENA.x - s0.x) / len };
    const spotA = { x: s0.x + side.x * 3, z: s0.z + side.z * 3 };
    const spotB = { x: s0.x - side.x * 3, z: s0.z - side.z * 3 };
    // Three kills short of the target: Ace has to earn the last three here.
    pa.kills = ARENA_MATCH.killTarget - 3;
    const shotsToKill = Math.ceil(MAX_HP / SHOT_DAMAGE);
    for (let kill = 0; kill < 3; kill++) {
      await waitFor(() => pb.alive);
      pa.x = spotA.x;
      pa.z = spotA.z;
      pb.x = spotB.x;
      pb.z = spotB.z;
      pb.crouch = false;
      await sleep(60);
      const deathsBefore = pb.deaths;
      for (let i = 0; i < shotsToKill + 2 && pb.deaths === deathsBefore; i++) {
        a.send("shoot", aimAt(spotA, spotB));
        await sleep(FIRE_INTERVAL_MS + 30);
      }
      expect(pb.deaths).toBe(deathsBefore + 1);
    }
    await waitFor(() => server.state.phase === "results");
    await waitFor(() => !!ends.a && !!ends.b);
    return { a, b, ends: ends as { a: ArenaMatchEnd; b: ArenaMatchEnd } };
  }

  it("tells everyone how each fighter did, and sends the site the fighters who have an account, signed", async () => {
    const { a, b, ends } = await playMatch({ pass: passFor("WalletOfAce", "Ace") }, { name: "Bolt" });

    // The same lines for everyone in the room.
    expect(ends.a.lines).toEqual(ends.b.lines);
    expect(ends.a.fighters).toBe(2);
    const ace = ends.a.lines[a.sessionId];
    const bolt = ends.a.lines[b.sessionId];
    expect(ace).toMatchObject({ place: 1, kills: ARENA_MATCH.killTarget, deaths: 0, bestStreak: 3 });
    expect(bolt).toMatchObject({ place: 2, kills: 0, deaths: 3, bestStreak: 0, headshots: 0 });
    // Ace came with a pass, Bolt as a visitor: only Ace's result is kept by the site.
    expect(ends.a.saved).toBe(true);
    expect(ends.b.saved).toBe(false);

    await waitFor(() => received.length > 0);
    const { signature, body } = received[0];
    const [, t, mac] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signature) ?? [];
    expect(mac).toBe(createHmac("sha256", SECRET).update(reportSigningText(Number(t), body)).digest("hex"));
    expect(Math.abs(Date.now() - Number(t))).toBeLessThan(5000);
    const report = readMatchReport(JSON.parse(body), { minFighters: ARENA_MATCH.minFighters, maxFighters: ARENA_MATCH.maxFighters, maxKills: ARENA_MATCH.killTarget + 10 }) as ArenaMatchReport;
    expect(report).not.toBeNull();
    expect(report.matchId).toBe(ends.a.matchId);
    expect(report.results).toEqual([{ wallet: "WalletOfAce", ...ace }]);
  });

  it("sends nothing, and says so, when reporting is not set up or nobody has an account", async () => {
    // Nobody with a pass.
    let match = await playMatch({ name: "Ace" }, { name: "Bolt" });
    expect(match.ends.a.saved).toBe(false);
    // A pass, but nowhere to report to.
    setReportTarget(null);
    match = await playMatch({ pass: passFor("WalletOfAce", "Ace") }, { name: "Bolt" });
    expect(match.ends.a.saved).toBe(false);
    await sleep(300);
    expect(received).toHaveLength(0);
  });

  it("counts nothing when a match stops because the others left", async () => {
    const room = await colyseus.createRoom("arena");
    const server = colyseus.getRoomById<State>(room.roomId);
    const a = await colyseus.connectTo(room, { pass: passFor("WalletOfAce", "Ace") });
    const b = await colyseus.connectTo(room, { name: "Bolt" });
    let told = 0;
    a.onMessage("matchEnd", () => told++);
    b.onMessage("matchEnd", () => told++);
    for (const c of [a, b]) for (const type of ["shot", "kill", "respawn", "pong", "chat"]) c.onMessage(type, () => {});
    await waitFor(() => server.state.phase === "live");

    // Ace is well ahead when Bolt walks out.
    server.state.players.get(a.sessionId)!.kills = 5;
    await b.leave();
    await waitFor(() => server.state.phase === "results");
    // The results still show who was ahead...
    expect(server.state.winner).toBe("Ace");
    // ...but it is not a finished match: no result for the room, none for the site.
    await sleep(300);
    expect(told).toBe(0);
    expect(received).toHaveLength(0);
    await a.leave();
  });
});
