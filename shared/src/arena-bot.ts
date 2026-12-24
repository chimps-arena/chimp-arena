/**
 * Arena fighters the server plays itself ("bots"), so a match can start the
 * moment one real player walks in, and nobody waits in an empty ring.
 *
 * This file is only the thinking: where a bot walks, who it looks at, when
 * it pulls the trigger. It has no server, no clock and no dice of its own
 * (time and randomness are passed in), so it can be tested on its own.
 *
 * What keeps them fair to play against:
 * - a bot's shot goes through the same server check as a person's (fire
 *   rate, magazine, cover, damage), from the same rifle;
 * - a bot only knows what a person could: someone it has a clear line to,
 *   in front of it, close behind it, or who has just shot it;
 * - it takes a moment to react, its aim wanders, it fires in bursts and it
 *   has to reload;
 * - no more than ARENA_BOTS.focusLimit of them go after the same fighter;
 * - they get sharper when real players are winning and ease off when real
 *   players are losing (see `nextBotLevel`).
 *
 * Bots are always labelled as bots on screen.
 */
import { ARENA, arenaCovers, shotBlockedAt, type Cover } from "./world-layout";
import { ARENA_FLOOR_MARGIN, arenaMatchCovers, type ArenaPhase } from "./arena-match";
import { MOVE_SPEED, type Vec3 } from "./hub";

export const ARENA_BOTS = {
  /** A match is topped up to this many fighters while fewer real players are in it. */
  fill: 6,
  /** How often the server lets each bot think and move. */
  tickMs: 66,
  /** Most bots that go after the same fighter at once. */
  focusLimit: 2,
  /** How sharp bots are, 0 (gentle) to 1 (deadly): where a room starts, and its limits. */
  startLevel: 0.3,
  minLevel: 0.08,
  maxLevel: 0.95,
  /** A real player killing a bot sharpens them a little; a bot killing a real player eases them more. */
  levelUp: 0.02,
  levelDown: 0.04,
} as const;

/** The room's bot level after a kill between a real player and a bot. */
export function nextBotLevel(level: number, realPlayerWon: boolean): number {
  const next = level + (realPlayerWon ? ARENA_BOTS.levelUp : -ARENA_BOTS.levelDown);
  return Math.min(ARENA_BOTS.maxLevel, Math.max(ARENA_BOTS.minLevel, next));
}

/* --------------------------------- skill --------------------------------- */

export interface BotSkill {
  /** From first seeing someone to the first shot. */
  reactionMs: number;
  /** How far the aim wanders, in radians (one standard deviation). */
  aimSigma: number;
  /** How fast it can swing its aim, radians a second. */
  turnRate: number;
  burstMin: number;
  burstMax: number;
  pauseMinMs: number;
  pauseMaxMs: number;
  /** Time between shots inside a burst. */
  cadenceMs: number;
  /** Chance that a burst is aimed at the head. */
  headChance: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function botSkill(level: number): BotSkill {
  const k = clamp01(level);
  return {
    reactionMs: lerp(780, 230, k),
    aimSigma: lerp(0.078, 0.016, k),
    turnRate: lerp(3.2, 9, k),
    burstMin: 3,
    burstMax: Math.round(lerp(4, 8, k)),
    pauseMinMs: lerp(650, 260, k),
    pauseMaxMs: lerp(1150, 480, k),
    cadenceMs: lerp(190, 125, k),
    headChance: lerp(0, 0.3, k),
  };
}

/* ------------------------------ finding a way ------------------------------ */

/** A fighter's body, as a circle on the floor. */
const BODY = 0.5;
/** A waypoint keeps this far from any cover. */
const NODE_PAD = 0.95;
/** A straight walk between two points keeps this far from any cover. */
const WALK_PAD = BODY + 0.12;
const RING_STEP = 3.5;
const LINK_REACH = RING_STEP * 1.5;
/** The furthest out a bot's body may be (the server refuses anything past the floor margin). */
const FLOOR_RADIUS = ARENA.radius - ARENA_FLOOR_MARGIN - 0.1;

export interface Point {
  x: number;
  z: number;
}

/** Places to walk between on the arena floor, and which pairs have a clear straight line. */
export interface ArenaNav {
  nodes: Point[];
  links: number[][];
  /** Everything that blocks walking and bullets in a match: the ring wall, the shut gates, the cover. */
  covers: Cover[];
}

/** Is the straight line from a to b at least `pad` clear of every cover? */
export function clearWalk(ax: number, az: number, bx: number, bz: number, covers: readonly Cover[], pad = WALK_PAD): boolean {
  const vx = bx - ax;
  const vz = bz - az;
  const len2 = vx * vx + vz * vz;
  for (const [cx, cz, r] of covers) {
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((cx - ax) * vx + (cz - az) * vz) / len2)) : 0;
    if (Math.hypot(cx - (ax + vx * t), cz - (az + vz * t)) < r + pad) return false;
  }
  return true;
}

let NAV: ArenaNav | null = null;

/** The arena's walking map. Built once: the layout never changes. */
export function arenaNav(): ArenaNav {
  if (NAV) return NAV;
  const covers = [...arenaCovers(), ...arenaMatchCovers()];
  const nodes: Point[] = [];
  for (let r = 6.5; r <= ARENA.radius - 5.5; r += RING_STEP) {
    const count = Math.max(8, Math.round((2 * Math.PI * r) / RING_STEP));
    for (let i = 0; i < count; i++) {
      // Every other ring is turned half a step, so the points sit like bricks, not in spokes.
      const a = ((i + (Math.round(r / RING_STEP) % 2) * 0.5) / count) * Math.PI * 2;
      const x = ARENA.x + Math.sin(a) * r;
      const z = ARENA.z + Math.cos(a) * r;
      if (covers.every(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) >= cr + NODE_PAD)) nodes.push({ x, z });
    }
  }
  const links: number[][] = nodes.map(() => []);
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      if (Math.hypot(a.x - b.x, a.z - b.z) > LINK_REACH) continue;
      if (!clearWalk(a.x, a.z, b.x, b.z, covers)) continue;
      links[i].push(j);
      links[j].push(i);
    }
  }
  NAV = { nodes, links, covers };
  return NAV;
}

/** The waypoint nearest to a point, preferring one it can walk straight to. */
function nearestNode(nav: ArenaNav, x: number, z: number): number {
  let best = -1;
  let bestD = Infinity;
  let open = -1;
  let openD = Infinity;
  for (let i = 0; i < nav.nodes.length; i++) {
    const n = nav.nodes[i];
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
    if (d < openD && d < LINK_REACH * 2 && clearWalk(x, z, n.x, n.z, nav.covers)) {
      openD = d;
      open = i;
    }
  }
  return open >= 0 ? open : best;
}

/**
 * The points to walk through to get from `from` to `to` (ending at `to`),
 * around the cover. One point when the straight line is clear.
 */
export function findPath(nav: ArenaNav, from: Point, to: Point): Point[] {
  if (clearWalk(from.x, from.z, to.x, to.z, nav.covers)) return [{ x: to.x, z: to.z }];
  const start = nearestNode(nav, from.x, from.z);
  const goal = nearestNode(nav, to.x, to.z);
  if (start < 0 || goal < 0) return [{ x: to.x, z: to.z }];

  // A* over a few hundred points: small enough for plain arrays.
  const n = nav.nodes.length;
  const cost = new Float64Array(n).fill(Infinity);
  const guess = new Float64Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open: number[] = [start];
  const far = (i: number) => Math.hypot(nav.nodes[i].x - nav.nodes[goal].x, nav.nodes[i].z - nav.nodes[goal].z);
  cost[start] = 0;
  guess[start] = far(start);
  while (open.length > 0) {
    let at = 0;
    for (let i = 1; i < open.length; i++) if (guess[open[i]] < guess[open[at]]) at = i;
    const cur = open[at];
    if (cur === goal) break;
    open[at] = open[open.length - 1];
    open.pop();
    closed[cur] = 1;
    for (const next of nav.links[cur]) {
      if (closed[next]) continue;
      const c = cost[cur] + Math.hypot(nav.nodes[cur].x - nav.nodes[next].x, nav.nodes[cur].z - nav.nodes[next].z);
      if (c >= cost[next]) continue;
      if (cost[next] === Infinity) open.push(next);
      cost[next] = c;
      guess[next] = c + far(next);
      cameFrom[next] = cur;
    }
  }
  const out: Point[] = [{ x: to.x, z: to.z }];
  if (cameFrom[goal] < 0 && goal !== start) return out; // cut off (should not happen: the floor is one piece)
  for (let i = goal; i >= 0; i = cameFrom[i]) out.unshift(nav.nodes[i]);
  return out;
}

/** Push a body out of any cover it overlaps and back onto the floor. */
export function keepOnFloor(p: Point, covers: readonly Cover[]): void {
  for (let pass = 0; pass < 2; pass++) {
    for (const [cx, cz, cr] of covers) {
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      const min = cr + BODY;
      if (d < min && d > 1e-6) {
        p.x = cx + (dx / d) * min;
        p.z = cz + (dz / d) * min;
      }
    }
    const r = Math.hypot(p.x - ARENA.x, p.z - ARENA.z);
    if (r > FLOOR_RADIUS) {
      p.x = ARENA.x + ((p.x - ARENA.x) / r) * FLOOR_RADIUS;
      p.z = ARENA.z + ((p.z - ARENA.z) / r) * FLOOR_RADIUS;
    }
  }
}

/* --------------------------------- the mind --------------------------------- */

/** What one bot remembers between ticks. */
export interface BotMind {
  rnd: () => number;
  /** The distance it likes to fight at, metres. */
  range: number;
  /** A little better or worse than the room's level. */
  bias: number;
  /** Crouches for long shots. */
  croucher: boolean;
  targetId: string;
  /** When the target came into view (0 = not in view). */
  seenSince: number;
  lastSeenAt: number;
  lastSeenX: number;
  lastSeenZ: number;
  /** The target's sideways speed as seen from here, smoothed. */
  targetDrift: number;
  aimYaw: number;
  aimPitch: number;
  aimSet: boolean;
  errYaw: number;
  errPitch: number;
  burstLeft: number;
  burstShots: number;
  headBurst: boolean;
  pauseUntil: number;
  nextShotAt: number;
  strafeDir: 1 | -1;
  strafeUntil: number;
  path: Point[];
  goalX: number;
  goalZ: number;
  repathAt: number;
  /** Seconds in a row it has barely moved while trying to. */
  stuck: number;
  hurtBy: string;
  hurtAt: number;
}

export function newBotMind(rnd: () => number): BotMind {
  return {
    rnd,
    range: 9 + rnd() * 15,
    bias: (rnd() - 0.5) * 0.24,
    croucher: rnd() < 0.3,
    targetId: "",
    seenSince: 0,
    lastSeenAt: 0,
    lastSeenX: 0,
    lastSeenZ: 0,
    targetDrift: 0,
    aimYaw: 0,
    aimPitch: 0,
    aimSet: false,
    errYaw: 0,
    errPitch: 0,
    burstLeft: 0,
    burstShots: 0,
    headBurst: false,
    pauseUntil: 0,
    nextShotAt: 0,
    strafeDir: rnd() < 0.5 ? 1 : -1,
    strafeUntil: 0,
    path: [],
    goalX: NaN,
    goalZ: NaN,
    repathAt: 0,
    stuck: 0,
    hurtBy: "",
    hurtAt: 0,
  };
}

/** Back from a kill or placed at a spawn: forget the route and the fight, keep the character. */
export function resetBotMind(mind: BotMind): void {
  mind.targetId = "";
  mind.seenSince = 0;
  mind.lastSeenAt = 0;
  mind.burstLeft = 0;
  mind.pauseUntil = 0;
  mind.path = [];
  mind.goalX = NaN;
  mind.goalZ = NaN;
  mind.repathAt = 0;
  mind.stuck = 0;
  mind.aimSet = false;
  mind.hurtBy = "";
}

/** Tell a bot who just shot it: it may turn on them even if they were behind it. */
export function botHurt(mind: BotMind, by: string, now: number): void {
  mind.hurtBy = by;
  mind.hurtAt = now;
}

/** The bot's own body, as the server holds it. */
export interface BotBody {
  x: number;
  z: number;
  ry: number;
  hp: number;
  alive: boolean;
  /** Rounds in the magazine, and whether a reload is running. */
  ammo: number;
  reloading: boolean;
}

/** Another fighter in the ring. */
export interface BotOther {
  id: string;
  x: number;
  /** Feet above the floor (a jump). */
  y: number;
  z: number;
  crouch: boolean;
  alive: boolean;
}

export interface BotWorld {
  /** Server time, ms. */
  now: number;
  /** Seconds since this bot last thought. */
  dt: number;
  phase: ArenaPhase;
  /** The room's bot level, 0..1. */
  level: number;
  nav: ArenaNav;
  /** How many other bots are already after this fighter. */
  focus: (id: string) => number;
}

/** What the bot does this tick. The server applies it (and still checks the shot). */
export interface BotOrder {
  x: number;
  z: number;
  ry: number;
  pitch: number;
  crouch: boolean;
  shoot: { o: Vec3; d: Vec3 } | null;
  reload: boolean;
  targetId: string;
}

const MUZZLE_HEIGHT = { stand: 1.42, crouch: 1.05 };
const CHEST = { stand: 1.15, crouch: 0.85 };
const HEAD = { stand: 1.72, crouch: 1.25 };
/** How far to the side of straight ahead a bot notices someone. */
const VIEW_HALF_ANGLE = (105 * Math.PI) / 180;
/** Anyone this close is noticed whichever way the bot faces (footsteps). */
const HEAR_RANGE = 9;
const HURT_MEMORY_MS = 2500;
const LOST_AFTER_MS = 4000;
const PACE = { fight: 4.4, back: 3.4, walk: MOVE_SPEED.walk, run: 7.8 };

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** A bell-curve random number (mean 0, deviation 1). */
function gauss(rnd: () => number): number {
  const u = Math.max(1e-9, rnd());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

/** Can a shot from `me` reach `other`'s chest? The same test the server puts every bullet through. */
function canSee(me: BotBody, crouch: boolean, other: BotOther, covers: readonly Cover[]): boolean {
  const o = { x: me.x, y: crouch ? MUZZLE_HEIGHT.crouch : MUZZLE_HEIGHT.stand, z: me.z };
  const tx = other.x - o.x;
  const ty = other.y + (other.crouch ? CHEST.crouch : CHEST.stand) - o.y;
  const tz = other.z - o.z;
  const dist = Math.hypot(tx, ty, tz);
  if (dist < 1e-6) return true;
  return shotBlockedAt(o, { x: tx / dist, y: ty / dist, z: tz / dist }, covers, dist) >= dist - 0.05;
}

/** Walk toward a far point around the cover: the direction to step in now. */
function follow(mind: BotMind, me: BotBody, goal: Point, world: BotWorld): Point {
  const moved = !(Math.hypot(goal.x - mind.goalX, goal.z - mind.goalZ) < 3.5);
  if (moved || mind.path.length === 0 || world.now >= mind.repathAt) {
    mind.path = findPath(world.nav, me, goal);
    mind.goalX = goal.x;
    mind.goalZ = goal.z;
    mind.repathAt = world.now + 1200 + mind.rnd() * 600;
  }
  // Reached a point on the way, or can already walk straight to the one after it: drop it.
  while (mind.path.length > 1) {
    const first = mind.path[0];
    const second = mind.path[1];
    if (Math.hypot(first.x - me.x, first.z - me.z) < 1.1 || clearWalk(me.x, me.z, second.x, second.z, world.nav.covers)) mind.path.shift();
    else break;
  }
  const next = mind.path[0] ?? goal;
  const dx = next.x - me.x;
  const dz = next.z - me.z;
  const d = Math.hypot(dx, dz);
  return d > 1e-6 ? { x: dx / d, z: dz / d } : { x: 0, z: 0 };
}

/** A waypoint in the busy middle of the floor, for a bot with nobody to fight. */
function roamGoal(mind: BotMind, nav: ArenaNav): Point {
  for (let i = 0; i < 12; i++) {
    const n = nav.nodes[Math.floor(mind.rnd() * nav.nodes.length)];
    const r = Math.hypot(n.x - ARENA.x, n.z - ARENA.z);
    if (r > 9 && r < 33) return n;
  }
  return nav.nodes[Math.floor(mind.rnd() * nav.nodes.length)];
}

/**
 * One tick of one bot: look, choose who to fight, move, aim and maybe fire.
 * Never moves the bot itself; returns where it should be and what it does.
 */
export function botThink(mind: BotMind, me: BotBody, others: readonly BotOther[], world: BotWorld): BotOrder {
  const { now, dt, nav } = world;
  const order: BotOrder = { x: me.x, z: me.z, ry: me.ry, pitch: 0, crouch: false, shoot: null, reload: false, targetId: "" };
  if (!me.alive) return order;
  if (!mind.aimSet) {
    mind.aimYaw = me.ry;
    mind.aimPitch = 0;
    mind.aimSet = true;
  }
  const skill = botSkill(world.level + mind.bias);
  const live = world.phase === "live";

  /* ---- who can it see? ---- */
  let target: BotOther | null = null;
  let targetDist = 0;
  let visible = false;
  if (live) {
    let bestScore = Infinity;
    for (const o of others) {
      if (!o.alive) continue;
      const dx = o.x - me.x;
      const dz = o.z - me.z;
      const dist = Math.hypot(dx, dz);
      const noticed =
        dist < HEAR_RANGE ||
        Math.abs(turn(mind.aimYaw, Math.atan2(dx, dz))) < VIEW_HALF_ANGLE ||
        (o.id === mind.hurtBy && now - mind.hurtAt < HURT_MEMORY_MS) ||
        o.id === mind.targetId;
      if (!noticed || !canSee(me, false, o, nav.covers)) continue;
      const mine = o.id === mind.targetId;
      const score = dist - (mine ? 7 : 0) - (o.id === mind.hurtBy && now - mind.hurtAt < HURT_MEMORY_MS ? 5 : 0) + (!mine && world.focus(o.id) >= ARENA_BOTS.focusLimit ? 60 : 0);
      if (score < bestScore) {
        bestScore = score;
        target = o;
        targetDist = dist;
      }
    }
    visible = target !== null;
    if (!target && mind.targetId && now - mind.lastSeenAt < LOST_AFTER_MS) {
      // Out of sight for now: remember them and go looking.
      target = others.find((o) => o.id === mind.targetId && o.alive) ?? null;
      if (target) targetDist = Math.hypot(target.x - me.x, target.z - me.z);
    }
  }

  if (target && visible) {
    if (target.id !== mind.targetId || mind.seenSince === 0) {
      // A new sighting: the reaction clock starts, a touch later when they were out of the corner of the eye.
      const side = Math.abs(turn(mind.aimYaw, Math.atan2(target.x - me.x, target.z - me.z)));
      mind.seenSince = now + (side > 0.9 ? 140 : 0);
      mind.targetDrift = 0;
      if (target.id !== mind.targetId) mind.burstLeft = 0;
    } else {
      // How fast are they crossing the sights? Moving targets are harder to hold.
      const ox = target.x - mind.lastSeenX;
      const oz = target.z - mind.lastSeenZ;
      const px = -(target.z - me.z) / Math.max(targetDist, 1e-6);
      const pz = (target.x - me.x) / Math.max(targetDist, 1e-6);
      const drift = Math.abs(ox * px + oz * pz) / Math.max(dt, 1e-3);
      mind.targetDrift += (Math.min(drift, 10) - mind.targetDrift) * Math.min(1, dt * 6);
    }
    mind.targetId = target.id;
    mind.lastSeenAt = now;
    mind.lastSeenX = target.x;
    mind.lastSeenZ = target.z;
  } else {
    if (mind.seenSince !== 0 && now - mind.lastSeenAt > 300) mind.seenSince = 0;
    if (!target) mind.targetId = "";
  }
  order.targetId = mind.targetId;

  /* ---- where to walk ---- */
  let dirX = 0;
  let dirZ = 0;
  let pace = 0;
  let strafing = false;
  const crouchShot = visible && mind.croucher && targetDist > 22 && mind.burstLeft > 0;
  if (world.phase === "countdown") {
    // At the spawn, waiting for the count: stand and face the middle.
    mind.path = [];
  } else if (target && visible) {
    const tx = (target.x - me.x) / Math.max(targetDist, 1e-6);
    const tz = (target.z - me.z) / Math.max(targetDist, 1e-6);
    const close = targetDist > mind.range + 4 ? 1 : targetDist < mind.range - 4 ? -1 : 0;
    if (now >= mind.strafeUntil) {
      if (mind.rnd() < 0.7) mind.strafeDir = mind.strafeDir === 1 ? -1 : 1;
      mind.strafeUntil = now + 450 + mind.rnd() * 1100;
    }
    const side = close === 0 ? 1 : 0.65;
    dirX = tx * close + -tz * mind.strafeDir * side;
    dirZ = tz * close + tx * mind.strafeDir * side;
    pace = crouchShot ? MOVE_SPEED.crouch : close < 0 ? PACE.back : mind.burstLeft > 0 ? PACE.fight : PACE.walk;
    strafing = true;
    mind.path = [];
  } else if (target) {
    // Hunting: to where they were last seen.
    const goal = { x: mind.lastSeenX, z: mind.lastSeenZ };
    if (Math.hypot(goal.x - me.x, goal.z - me.z) < 2.5) {
      mind.targetId = "";
      order.targetId = "";
    } else {
      const d = follow(mind, me, goal, world);
      dirX = d.x;
      dirZ = d.z;
      pace = PACE.run;
    }
  } else {
    if (!(Math.hypot(mind.goalX - me.x, mind.goalZ - me.z) > 2)) {
      const g = roamGoal(mind, nav);
      mind.goalX = g.x;
      mind.goalZ = g.z;
      mind.path = [];
    }
    const d = follow(mind, me, { x: mind.goalX, z: mind.goalZ }, world);
    dirX = d.x;
    dirZ = d.z;
    pace = live ? PACE.run : PACE.walk;
  }

  const len = Math.hypot(dirX, dirZ);
  if (len > 1e-6 && pace > 0) {
    const step = pace * dt;
    const next = { x: me.x + (dirX / len) * step, z: me.z + (dirZ / len) * step };
    keepOnFloor(next, nav.covers);
    // Don't stand inside another fighter.
    for (const o of others) {
      if (!o.alive) continue;
      const dx = next.x - o.x;
      const dz = next.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d < BODY * 2 && d > 1e-6) {
        next.x = o.x + (dx / d) * BODY * 2;
        next.z = o.z + (dz / d) * BODY * 2;
        keepOnFloor(next, nav.covers);
      }
    }
    const got = Math.hypot(next.x - me.x, next.z - me.z);
    if (got < step * 0.35) {
      mind.stuck += dt;
      if (strafing) {
        // Sidestepped into cover or the wall: go the other way.
        mind.strafeDir = mind.strafeDir === 1 ? -1 : 1;
        mind.strafeUntil = now + 500 + mind.rnd() * 700;
      } else if (mind.stuck > 0.5) {
        mind.repathAt = 0;
        mind.goalX = NaN;
        mind.stuck = 0;
      }
    } else mind.stuck = 0;
    order.x = next.x;
    order.z = next.z;
  }

  /* ---- where to look ---- */
  const muzzleY = crouchShot ? MUZZLE_HEIGHT.crouch : MUZZLE_HEIGHT.stand;
  let wantYaw = mind.aimYaw;
  let wantPitch = 0;
  let aimY = 0;
  if (target && visible) {
    aimY = target.y + (mind.headBurst ? (target.crouch ? HEAD.crouch : HEAD.stand) : target.crouch ? CHEST.crouch : CHEST.stand);
    wantYaw = Math.atan2(target.x - order.x, target.z - order.z);
    wantPitch = Math.atan2(aimY - muzzleY, Math.max(targetDist, 0.5));
  } else if (world.phase === "countdown") {
    wantYaw = Math.atan2(ARENA.x - me.x, ARENA.z - me.z);
  } else if (len > 1e-6) {
    wantYaw = Math.atan2(dirX, dirZ);
  }
  const maxTurn = skill.turnRate * dt;
  mind.aimYaw += Math.max(-maxTurn, Math.min(maxTurn, turn(mind.aimYaw, wantYaw)));
  mind.aimPitch += Math.max(-maxTurn * 0.7, Math.min(maxTurn * 0.7, wantPitch - mind.aimPitch));
  order.ry = mind.aimYaw;
  order.pitch = mind.aimPitch;
  order.crouch = crouchShot;

  /* ---- the trigger ---- */
  if (me.ammo <= 0 && !me.reloading) order.reload = true;
  else if (!visible && !me.reloading && me.ammo <= 10 && now - mind.lastSeenAt > 1200) order.reload = true;

  const onTarget = target !== null && visible && Math.abs(turn(mind.aimYaw, wantYaw)) < 0.1;
  const reacted = mind.seenSince !== 0 && now - mind.seenSince >= skill.reactionMs;
  if (live && target && onTarget && reacted && !me.reloading && me.ammo > 0 && now >= mind.nextShotAt && now >= mind.pauseUntil) {
    if (mind.burstLeft <= 0) {
      mind.burstLeft = skill.burstMin + Math.floor(mind.rnd() * (skill.burstMax - skill.burstMin + 1));
      mind.burstShots = 0;
      mind.headBurst = mind.rnd() < skill.headChance;
      // Where this burst is off by: worse at a target crossing the sights, and on the move.
      const wobble = skill.aimSigma * (1 + mind.targetDrift * 0.1 + (pace > PACE.fight ? 0.25 : 0));
      mind.errYaw = gauss(mind.rnd) * wobble;
      mind.errPitch = gauss(mind.rnd) * wobble * 0.6;
    }
    const sin = Math.sin(mind.aimYaw);
    const cos = Math.cos(mind.aimYaw);
    const o = { x: order.x + sin * 0.85 - cos * 0.2, y: muzzleY, z: order.z + cos * 0.85 + sin * 0.2 };
    const dx = target.x - o.x;
    const dz = target.z - o.z;
    const yaw = Math.atan2(dx, dz) + mind.errYaw + gauss(mind.rnd) * skill.aimSigma * 0.45;
    // Each shot in a burst climbs a little, like the rifle does in a player's hands.
    const pitch = Math.atan2(aimY - o.y, Math.max(Math.hypot(dx, dz), 0.5)) + mind.errPitch + gauss(mind.rnd) * skill.aimSigma * 0.3 + mind.burstShots * 0.0035;
    order.shoot = { o, d: { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) } };
    mind.burstLeft--;
    mind.burstShots++;
    mind.nextShotAt = now + skill.cadenceMs * (0.9 + mind.rnd() * 0.25);
    if (mind.burstLeft === 0) mind.pauseUntil = now + skill.pauseMinMs + mind.rnd() * (skill.pauseMaxMs - skill.pauseMinMs);
  }
  return order;
}
