// Dev tool: fills an Arena match with bots that circle the ring and shoot
// each other, so one person can see a live match (or watch one as a spectator).
//
//   node scripts/arena-bots.mjs [count=4] [serverUrl=http://localhost:2567]
//
// Bots play by the same rules as people: the server checks their moves and
// decides their shots. So this doubles as a smoke test:
//   ARENA_BOTS_SECONDS=40 node scripts/arena-bots.mjs   -> run, check, exit 0/1
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { Client } = require("@colyseus/sdk");

const COUNT = Math.min(8, Number(process.argv[2] ?? 4));
const SERVER = process.argv[3] ?? "http://localhost:2567";
const CHARACTERS = JSON.parse(readFileSync(new URL("../shared/src/characters.json", import.meta.url), "utf8"));

// Mirrors shared/src/world-layout.ts (plain .mjs can't import the TS).
const A = (300 * Math.PI) / 180;
const ARENA = { x: Math.sin(A) * 470, z: Math.cos(A) * 470 };
const LANE = 31.5; // a ring between the crates (27) and the spawns (36): clear of all cover
const SPEED = 4.6;
const FIRE_MS = 150;

const stats = { phases: new Set(), shots: 0, hits: 0, kills: 0, winner: "", errors: [] };
const bots = [];

async function addBot(i) {
  const look = CHARACTERS[(i * 7) % CHARACTERS.length];
  const room = await new Client(SERVER).joinOrCreate("arena", { name: look.name, skin: look.id });
  const bot = { room, angle: 0, dir: i % 2 ? 1 : -1, placed: false, lastShot: 0, x: 0, z: 0 };
  room.onMessage("ping", (id) => room.send("pong", id));
  room.onMessage("respawn", (spot) => {
    bot.x = spot.x;
    bot.z = spot.z;
    bot.angle = Math.atan2(spot.x - ARENA.x, spot.z - ARENA.z);
    bot.placed = true;
  });
  room.onMessage("shot", (s) => {
    if (s.from !== room.sessionId) return;
    stats.shots++;
    if (s.hit) stats.hits++;
  });
  room.onMessage("kill", (k) => {
    if (k.killer === room.sessionId) stats.kills++;
  });
  room.onMessage("chat", () => {});
  room.onMessage("travel", () => {});
  room.onError((code, message) => stats.errors.push(`${code} ${message}`));
  bots.push(bot);
}

function step(bot, dt, now) {
  const { room } = bot;
  const state = room.state;
  const me = state.players?.get(room.sessionId);
  if (!me) return;
  stats.phases.add(state.phase);
  if (state.winner) stats.winner = state.winner;
  if (!bot.placed) {
    bot.x = me.x;
    bot.z = me.z;
    bot.angle = Math.atan2(me.x - ARENA.x, me.z - ARENA.z);
    bot.placed = true;
  }
  if (!me.alive) return;

  // Walk in from the spawn ring to the lane, then around it.
  const r = Math.hypot(bot.x - ARENA.x, bot.z - ARENA.z);
  const wantR = r + Math.max(-SPEED * dt, Math.min(SPEED * dt, LANE - r));
  bot.angle += (bot.dir * SPEED * dt) / LANE;
  bot.x = ARENA.x + Math.sin(bot.angle) * wantR;
  bot.z = ARENA.z + Math.cos(bot.angle) * wantR;

  // Face and shoot the nearest living opponent.
  let target = null;
  let best = Infinity;
  state.players.forEach((p, id) => {
    if (id === room.sessionId || !p.alive) return;
    const d = Math.hypot(p.x - bot.x, p.z - bot.z);
    if (d < best) {
      best = d;
      target = p;
    }
  });
  const ry = target ? Math.atan2(target.x - bot.x, target.z - bot.z) : bot.angle;
  room.send("move", { x: bot.x, z: bot.z, y: 0, ry, pitch: 0, crouch: false });
  if (target && state.phase === "live" && now - bot.lastShot > FIRE_MS) {
    bot.lastShot = now;
    // A little scatter: bots that never miss make a dull match.
    const o = { x: bot.x, y: 1.4, z: bot.z };
    const d = { x: target.x - bot.x + (Math.random() - 0.5) * 1.6, y: (Math.random() - 0.5) * 0.4, z: target.z - bot.z + (Math.random() - 0.5) * 1.6 };
    room.send("shoot", { o, d });
    if (Math.random() < 0.04) room.send("reload");
  }
}

for (let i = 0; i < COUNT; i++) await addBot(i);
console.log(`${COUNT} bots in the Arena on ${SERVER}. Ctrl+C to stop.`);

let last = Date.now();
const loop = setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.2, (now - last) / 1000);
  last = now;
  for (const b of bots) step(b, dt, now);
}, 66);

async function stop(code) {
  clearInterval(loop);
  await Promise.all(bots.map((b) => b.room.leave().catch(() => {})));
  process.exit(code);
}
process.on("SIGINT", () => void stop(0));

if (process.env.ARENA_BOTS_SECONDS) {
  setTimeout(() => {
    const ok = stats.errors.length === 0 && stats.phases.has("countdown") && stats.phases.has("live") && stats.hits > 0 && stats.kills > 0;
    console.log(JSON.stringify({ ...stats, phases: [...stats.phases], ok }));
    void stop(ok ? 0 : 1);
  }, Number(process.env.ARENA_BOTS_SECONDS) * 1000);
}
