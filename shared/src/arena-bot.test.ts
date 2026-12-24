import { describe, expect, it } from "vitest";
import {
  ARENA_BOTS,
  arenaNav,
  botHurt,
  botSkill,
  botThink,
  clearWalk,
  findPath,
  newBotMind,
  nextBotLevel,
  type BotBody,
  type BotOther,
  type BotWorld,
} from "./arena-bot";
import { arenaPieces, arenaSpawns, insideCover, onArenaFloor } from "./arena-match";
import { BODY_RADIUS, FIRE_INTERVAL_MS, MAG_SIZE, rayVsPlayer } from "./hub";
import { mulberry32 } from "./rng";
import { ARENA } from "./world-layout";

const TICK = ARENA_BOTS.tickMs;

function world(now: number, over: Partial<BotWorld> = {}): BotWorld {
  return { now, dt: TICK / 1000, phase: "live", level: 0.5, nav: arenaNav(), focus: () => 0, ...over };
}

/** Run one bot for a while against fighters who stand still. Returns what happened. */
function run(opts: { seed: number; seconds: number; start: { x: number; z: number; ry?: number }; others: BotOther[]; over?: Partial<BotWorld>; startNow?: number }) {
  const mind = newBotMind(mulberry32(opts.seed));
  const me: BotBody = { x: opts.start.x, z: opts.start.z, ry: opts.start.ry ?? 0, hp: 100, alive: true, ammo: MAG_SIZE, reloading: false };
  const shots: { at: number; hit: string | null }[] = [];
  const track: { x: number; z: number }[] = [];
  let now = opts.startNow ?? 10_000;
  let reloadUntil = 0;
  let lastShot = 0;
  let tooFast = 0;
  for (let i = 0; i < (opts.seconds * 1000) / TICK; i++) {
    now += TICK;
    if (reloadUntil && now >= reloadUntil) {
      me.ammo = MAG_SIZE;
      reloadUntil = 0;
    }
    me.reloading = reloadUntil !== 0;
    const order = botThink(mind, me, opts.others, world(now, opts.over));
    me.x = order.x;
    me.z = order.z;
    me.ry = order.ry;
    track.push({ x: me.x, z: me.z });
    if (order.reload && !reloadUntil) reloadUntil = now + 1500;
    if (order.shoot) {
      if (now - lastShot < FIRE_INTERVAL_MS) tooFast++;
      lastShot = now;
      me.ammo--;
      let hit: string | null = null;
      for (const o of opts.others) if (rayVsPlayer(order.shoot.o, order.shoot.d, { x: o.x, y: o.y, z: o.z }, BODY_RADIUS, o.crouch ? 1.45 : 1.95)) hit = o.id;
      shots.push({ at: now, hit });
    }
  }
  return { me, mind, shots, track, tooFast, startedAt: opts.startNow ?? 10_000 };
}

const standing = (id: string, x: number, z: number): BotOther => ({ id, x, y: 0, z, crouch: false, alive: true });

describe("arena walking map", () => {
  const nav = arenaNav();

  it("covers the floor with points that are all legal places to stand", () => {
    expect(nav.nodes.length).toBeGreaterThan(200);
    for (const n of nav.nodes) {
      expect(onArenaFloor(n.x, n.z)).toBe(true);
      expect(insideCover(n.x, n.z, nav.covers, -0.9)).toBe(false);
    }
  });

  it("is one piece: every point can be reached from every other", () => {
    const seen = new Set<number>([0]);
    const queue = [0];
    while (queue.length > 0) {
      for (const next of nav.links[queue.pop()!]) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    expect(seen.size).toBe(nav.nodes.length);
  });

  it("finds a way around cover between any two spawns, every leg of it clear", () => {
    const spawns = arenaSpawns();
    for (let i = 0; i < spawns.length; i++) {
      for (let j = 0; j < spawns.length; j++) {
        if (i === j) continue;
        const path = [spawns[i], ...findPath(nav, spawns[i], spawns[j])];
        expect(path[path.length - 1]).toMatchObject({ x: spawns[j].x, z: spawns[j].z });
        // The first and last legs join the map from an arbitrary spot, so they get a little less room.
        for (let k = 1; k < path.length; k++) expect(clearWalk(path[k - 1].x, path[k - 1].z, path[k].x, path[k].z, nav.covers, 0.5)).toBe(true);
      }
    }
  });
});

describe("arena bot", () => {
  const [spawnA, , , , spawnE] = arenaSpawns(); // opposite sides of the ring

  it("never leaves the floor or walks through cover, whatever it is doing", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const nav = arenaNav();
      // One opponent hiding behind the middle block, one in the open.
      const others = [standing("far", spawnE.x, spawnE.z), standing("mid", ARENA.x + 6, ARENA.z + 6)];
      const { track } = run({ seed, seconds: 40, start: spawnA, others });
      for (const p of track) {
        expect(onArenaFloor(p.x, p.z)).toBe(true);
        // the same test the server's move check uses
        expect(insideCover(p.x, p.z, nav.covers)).toBe(false);
      }
    }
  });

  it("goes and finds an opponent it cannot see from its spawn, then hits them", () => {
    // Straight across the ring: the middle block is in the way.
    const { shots } = run({ seed: 7, seconds: 30, start: spawnA, others: [standing("far", spawnE.x, spawnE.z)] });
    expect(shots.length).toBeGreaterThan(5);
    expect(shots.some((s) => s.hit === "far")).toBe(true);
  });

  it("takes time to react: no shot the instant someone comes into view", () => {
    for (const level of [0.1, 0.5, 0.9]) {
      // In the open, 12 m in front of the bot, facing it.
      const start = { x: ARENA.x + 31.5, z: ARENA.z, ry: 0 };
      const { shots, startedAt } = run({ seed: 11, seconds: 6, start, others: [standing("near", start.x, start.z + 12)], over: { level } });
      expect(shots.length).toBeGreaterThan(0);
      // The slowest it could be for this level (its own bias makes it a little better or worse).
      expect(shots[0].at - startedAt).toBeGreaterThanOrEqual(botSkill(level + 0.12).reactionMs);
    }
  });

  it("is a worse shot at a low level than at a high one", () => {
    const accuracy = (level: number) => {
      let fired = 0;
      let hit = 0;
      for (const seed of [21, 22, 23, 24, 25, 26, 27, 28]) {
        const start = { x: ARENA.x + 31.5, z: ARENA.z, ry: 0 };
        const { shots } = run({ seed, seconds: 12, start, others: [standing("near", start.x + 3, start.z + 16)], over: { level } });
        fired += shots.length;
        hit += shots.filter((s) => s.hit).length;
      }
      return hit / fired;
    };
    const gentle = accuracy(0.1);
    const sharp = accuracy(0.9);
    expect(gentle).toBeGreaterThan(0.08);
    expect(gentle).toBeLessThan(0.55);
    expect(sharp).toBeGreaterThan(gentle + 0.2);
  });

  it("only fires while the match is live, and never faster than the rifle allows", () => {
    const start = { x: ARENA.x + 31.5, z: ARENA.z, ry: 0 };
    const others = [standing("near", start.x, start.z + 12)];
    for (const phase of ["waiting", "countdown", "results"] as const) {
      expect(run({ seed: 3, seconds: 5, start, others, over: { phase } }).shots).toHaveLength(0);
    }
    const live = run({ seed: 3, seconds: 20, start, others, over: { level: 0.95 } });
    expect(live.shots.length).toBeGreaterThan(20);
    expect(live.tooFast).toBe(0);
  });

  it("stands still at its spawn through the countdown", () => {
    const { track } = run({ seed: 5, seconds: 4, start: spawnA, others: [standing("far", spawnE.x, spawnE.z)], over: { phase: "countdown" } });
    for (const p of track) expect(Math.hypot(p.x - spawnA.x, p.z - spawnA.z)).toBeLessThan(0.01);
  });

  it("reloads when the magazine is empty and carries on", () => {
    const start = { x: ARENA.x + 31.5, z: ARENA.z, ry: 0 };
    const { shots } = run({ seed: 9, seconds: 45, start, others: [standing("near", start.x, start.z + 12)], over: { level: 0.9 } });
    expect(shots.length).toBeGreaterThan(MAG_SIZE + 5);
  });

  it("does not notice someone standing far behind it, until they shoot it", () => {
    const pillar = arenaPieces().find((p) => p.kind === "pillar")!;
    // Bot faces away from the opponent; countdown-free world but nothing in front to chase except roaming.
    const start = { x: ARENA.x + 31.5, z: ARENA.z, ry: 0 };
    const behind = standing("behind", start.x, start.z - 20);
    const mind = newBotMind(mulberry32(31));
    const me: BotBody = { x: start.x, z: start.z, ry: 0, hp: 100, alive: true, ammo: MAG_SIZE, reloading: false };
    const first = botThink(mind, me, [behind], world(20_000));
    expect(first.targetId).toBe("");
    botHurt(mind, "behind", 20_000);
    const after = botThink(mind, me, [behind], world(20_000 + TICK));
    expect(after.targetId).toBe("behind");
    expect(pillar).toBeDefined();
  });

  it("leaves a fighter alone when enough bots are already on them", () => {
    const start = { x: ARENA.x + 31.5, z: ARENA.z, ry: 0 };
    const crowded = standing("crowded", start.x, start.z + 10);
    const free = standing("free", start.x + 4, start.z + 18);
    const mind = newBotMind(mulberry32(41));
    const me: BotBody = { x: start.x, z: start.z, ry: 0, hp: 100, alive: true, ammo: MAG_SIZE, reloading: false };
    const order = botThink(mind, me, [crowded, free], world(30_000, { focus: (id) => (id === "crowded" ? ARENA_BOTS.focusLimit : 0) }));
    expect(order.targetId).toBe("free");
  });
});

describe("bot level", () => {
  it("rises a little when a real player wins a fight and falls more when one loses, inside its limits", () => {
    expect(nextBotLevel(0.3, true)).toBeCloseTo(0.3 + ARENA_BOTS.levelUp);
    expect(nextBotLevel(0.3, false)).toBeCloseTo(0.3 - ARENA_BOTS.levelDown);
    expect(nextBotLevel(ARENA_BOTS.maxLevel, true)).toBe(ARENA_BOTS.maxLevel);
    expect(nextBotLevel(ARENA_BOTS.minLevel, false)).toBe(ARENA_BOTS.minLevel);
  });
});
