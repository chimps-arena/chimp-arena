/**
 * An Arena match: a free-for-all inside the Gladiator Arena.
 *
 * Everything the open world enforces still applies (HubRoom: speed caps,
 * server-decided shots, lag compensation, fire rate, ammo). On top of it:
 *
 * - up to 8 fighters; everyone else in the room is a spectator with no body
 *   in the world, so a spectator can never block, shoot or be shot;
 * - the match runs itself: waiting -> countdown -> live -> results -> next;
 * - weapons only work while the match is live;
 * - fighters cannot leave the floor or walk through cover: the server
 *   refuses those moves, it does not trust the player's own machine;
 * - no rovers, no flights;
 * - while fewer real players are in the ring than `botFill`, the server
 *   plays the rest itself (shared/arena-bot.ts), so a match starts the
 *   moment one person walks in. A bot gives up its place as soon as a real
 *   player wants it. Bots are marked as bots on every screen;
 * - a ring full of real players comes off the "join any match" list, so the
 *   next person to press Fight gets a match of their own, not a place in line;
 * - when a match ends, everyone is told how each fighter did ("matchEnd"),
 *   and the result of every fighter who came with a pass goes to the site,
 *   which keeps their Glory (shared/glory.ts, ../report.ts).
 *
 * Free entry, no prizes (founders' decision, 2026-12-10).
 */
import type { Client } from "@colyseus/core";
import type { PlayerPass } from "@chimp-arena/shared";
import { verifyPass } from "../pass";
import { reportMatch, reportingEnabled } from "../report";
import {
  ARENA_BOTS,
  ARENA_MATCH,
  ARENA_READY,
  CHARACTERS,
  MAG_SIZE,
  RELOAD_MS,
  arenaNav,
  botHurt,
  botThink,
  mulberry32,
  newBotMind,
  nextBotLevel,
  recordSample,
  resetBotMind,
  arenaCovers,
  arenaMatchCovers,
  arenaSpawns,
  insideCover,
  onArenaFloor,
  rankStandings,
  safestSpawn,
  type ArenaJoinOptions,
  type ArenaMatchEnd,
  type ArenaMatchReport,
  type ArenaPhase,
  type BotMind,
  type BotOther,
  type Cover,
  type HubRespawnMessage,
  type HubShootMessage,
  type MatchLine,
} from "@chimp-arena/shared";
import { HubPlayer, HubRoom } from "./HubRoom";

type HubPlayerT = InstanceType<typeof HubPlayer>;

/** The ring wall, the shut gates and the cover on the floor. Fixed, so built once. */
const MATCH_COVERS: readonly Cover[] = [...arenaCovers(), ...arenaMatchCovers()];
/** Cover a fighter can't walk into (the ring wall is handled by onArenaFloor). */
const FLOOR_COVERS: readonly Cover[] = arenaMatchCovers();

const TICK_MS = 200;

export class ArenaRoom extends HubRoom {
  maxClients = ARENA_MATCH.seats;

  /** Phase lengths. Tests shorten these; nothing else should. */
  static timings = {
    countdownMs: ARENA_MATCH.countdownMs as number,
    liveMs: ARENA_MATCH.liveMs as number,
    resultsMs: ARENA_MATCH.resultsMs as number,
    respawnMs: ARENA_MATCH.respawnMs as number,
    loadShieldMs: ARENA_MATCH.loadShieldMs as number,
  };

  /**
   * A match is topped up to this many fighters with bots. 0 = no bots at all
   * (set ARENA_BOT_FILL=0 on the server, e.g. for a tournament).
   */
  static botFill: number = Math.max(0, Math.min(ARENA_MATCH.maxFighters, Number(process.env.ARENA_BOT_FILL ?? ARENA_BOTS.fill) || 0));

  private phaseEndsAt = 0;
  /** The fighters this room plays itself, by their id in `state.players`. */
  private bots = new Map<string, BotMind>();
  private botSeq = 0;
  /** How sharp this room's bots are right now (0..1); follows how the real players are doing. */
  private botLevel: number = ARENA_BOTS.startLevel;
  private lastBotTick = Date.now();
  /** This match so far, by fighter: kills in a row right now, the best run, and headshot kills. */
  private runs = new Map<string, { streak: number; best: number; heads: number }>();
  private matchSeq = 0;
  /** Off the "join any match" list (a ring full of real players); see `syncDoor`. */
  closed = false;
  /** People in the room without a fighter's place, and what they joined with. */
  private watching = new Map<string, { client: Client; options: ArenaJoinOptions; wantsToFight: boolean; pass: PlayerPass | null }>();
  /**
   * Fighters who joined a moment ago and may still be looking at a loading
   * screen: where they were put, and until when nobody can hurt them. Kept
   * here and not in the room's state, so no client is told who is covered.
   */
  private shields = new WeakMap<HubPlayerT, { x: number; z: number; until: number }>();

  onCreate(): void {
    super.onCreate();
    // The match is on this player's screen: a short grace, then they are fair game.
    this.onMessage(ARENA_READY, (client) => {
      const player = this.state.players.get(client.sessionId);
      const shield = player && this.shields.get(player);
      if (shield) shield.until = Math.min(shield.until, Date.now() + ARENA_MATCH.readyGraceMs);
    });
    this.respawnMs = ArenaRoom.timings.respawnMs;
    this.state.shieldMs = ArenaRoom.timings.loadShieldMs;
    this.state.phase = "waiting" satisfies ArenaPhase;
    this.state.killTarget = ARENA_MATCH.killTarget;
    this.clock.setInterval(() => this.tick(), TICK_MS);
    this.clock.setInterval(() => this.runBots(), ARENA_BOTS.tickMs);
  }

  /* ------------------------------ who is in ------------------------------ */

  onJoin(client: Client, options?: ArenaJoinOptions): void {
    const wantsToFight = options?.spectate !== true;
    // A real player always gets a bot's place.
    if (wantsToFight && this.state.players.size >= ARENA_MATCH.maxFighters) this.removeBot();
    if (wantsToFight && this.state.players.size < ARENA_MATCH.maxFighters) {
      super.onJoin(client, { name: options?.name, skin: options?.skin, pass: options?.pass });
      // Their body is in the ring from now, and their screen may not show it for seconds yet.
      const player = this.state.players.get(client.sessionId);
      if (player && this.state.shieldMs > 0) this.shields.set(player, { x: player.x, z: player.z, until: Date.now() + this.state.shieldMs });
      this.syncDoor();
      return;
    }
    // No body in the world: the client sees it has no player and shows the spectator camera.
    // Checked now: by the time a place comes free the pass itself may have run out.
    this.watching.set(client.sessionId, { client, options: options ?? {}, wantsToFight, pass: verifyPass(options?.pass) });
  }

  onLeave(client: Client): void {
    this.watching.delete(client.sessionId);
    super.onLeave(client);
    this.syncDoor();
  }

  /**
   * Take the room off the "join any match" list while every fighter's place
   * is held by a real player, and put it back when one comes free. The next
   * player then starts a new match (with bots) instead of waiting in line
   * here. Off the list is not locked: anyone who asks for this room by its id
   * (an event's spectators) still gets in.
   */
  private syncDoor(): void {
    let real = 0;
    this.state.players.forEach((p) => {
      if (!p.bot) real++;
    });
    const full = real >= ARENA_MATCH.maxFighters;
    if (full === this.closed) return;
    this.closed = full;
    void this.setPrivate(full);
  }

  /** Give free fighter places to the people waiting for one, first come first served. */
  private seatWaiting(): void {
    for (const [id, w] of this.watching) {
      if (!w.wantsToFight) continue;
      if (this.state.players.size >= ARENA_MATCH.maxFighters && !this.removeBot()) return;
      this.watching.delete(id);
      super.onJoin(w.client, { name: w.options.name, skin: w.options.skin }, w.pass);
    }
  }

  /* ------------------------------- the bots ------------------------------- */

  /** Add or drop one bot so the ring holds `botFill` fighters while real players are fewer than that. */
  private syncBots(): void {
    let real = 0;
    this.state.players.forEach((p) => {
      if (!p.bot) real++;
    });
    // Nobody connected and no place held: no bots (the room closes when the last person leaves).
    // A place held for someone whose connection dropped keeps the bots, and so the match:
    // a phone that lost signal for a moment comes back to the same fight.
    const want = this.clients.length === 0 && real === 0 ? 0 : Math.max(0, ArenaRoom.botFill - real);
    if (this.bots.size > want) this.removeBot();
    else if (this.bots.size < want && this.state.players.size < ARENA_MATCH.maxFighters) this.addOneBot();
  }

  private addOneBot(): void {
    // One of the roster's characters that nobody in the ring is wearing.
    const worn = new Set<string>();
    this.state.players.forEach((p) => worn.add(p.skin));
    const chimps = CHARACTERS.filter((c) => c.species === "chimp");
    const free = chimps.filter((c) => !worn.has(c.id));
    const pool = free.length > 0 ? free : chimps;
    const look = pool[Math.floor(Math.random() * pool.length)];
    const id = `bot-${++this.botSeq}`;
    this.addBot(id, look.name, look.id, this.spawnFor(id));
    this.bots.set(id, newBotMind(mulberry32((Math.random() * 0xffffffff) >>> 0)));
  }

  /** Take one bot out of the ring: one that is down if there is one, else the one with the fewest kills. */
  private removeBot(): boolean {
    let pick = "";
    let best = Infinity;
    for (const id of this.bots.keys()) {
      const p = this.state.players.get(id);
      const keep = p ? (p.alive ? 1000 : 0) + p.kills : -1;
      if (keep < best) {
        best = keep;
        pick = id;
      }
    }
    if (!pick) return false;
    this.bots.delete(pick);
    this.state.players.delete(pick);
    return true;
  }

  /** Let every bot think, move and maybe fire. Their shots go through `fire`, like anyone's. */
  private runBots(): void {
    const now = Date.now();
    const dt = Math.min(0.25, (now - this.lastBotTick) / 1000);
    this.lastBotTick = now;
    if (this.bots.size === 0) return;

    const everyone: BotOther[] = [];
    // A fighter still behind their loading screen is nobody's target: to a bot they are not there yet.
    this.state.players.forEach((p, id) => everyone.push({ id, x: p.x, y: p.y, z: p.z, crouch: p.crouch, alive: p.alive && !this.shielded(p) }));
    // Who each bot is after, so they spread out instead of all turning on one fighter.
    const after = new Map<string, number>();
    for (const mind of this.bots.values()) if (mind.targetId) after.set(mind.targetId, (after.get(mind.targetId) ?? 0) + 1);

    const nav = arenaNav();
    const phase = this.state.phase as ArenaPhase;
    for (const [id, mind] of this.bots) {
      const p = this.state.players.get(id);
      const track = p && this.tracks.get(p);
      if (!p || !track || !p.alive) continue;
      if (track.reloadUntil !== 0 && now >= track.reloadUntil) {
        track.ammo = MAG_SIZE;
        track.reloadUntil = 0;
      }
      const was = mind.targetId;
      const order = botThink(
        mind,
        { x: p.x, z: p.z, ry: p.ry, hp: p.hp, alive: p.alive, ammo: track.ammo, reloading: track.reloadUntil !== 0 },
        everyone.filter((o) => o.id !== id),
        { now, dt, phase, level: this.botLevel, nav, focus: (target) => (after.get(target) ?? 0) - (target === was ? 1 : 0) },
      );
      if (order.targetId !== was) {
        if (was) after.set(was, (after.get(was) ?? 1) - 1);
        if (order.targetId) after.set(order.targetId, (after.get(order.targetId) ?? 0) + 1);
      }
      p.x = order.x;
      p.z = order.z;
      p.ry = order.ry;
      p.pitch = order.pitch;
      p.crouch = order.crouch;
      track.lastMoveAt = now;
      recordSample(track.hist, { t: now, x: p.x, y: 0, z: p.z, crouch: p.crouch });
      if (order.reload && track.reloadUntil === 0 && track.ammo < MAG_SIZE) track.reloadUntil = now + RELOAD_MS;
      if (order.shoot) this.fire(id, order.shoot);
    }
  }

  protected onHit(shooterId: string, targetId: string): void {
    const mind = this.bots.get(targetId);
    if (mind) botHurt(mind, shooterId, Date.now());
  }

  protected onKilled(killerId: string, victimId: string, headshot: boolean): void {
    const run = this.runs.get(killerId) ?? { streak: 0, best: 0, heads: 0 };
    run.streak++;
    run.best = Math.max(run.best, run.streak);
    if (headshot) run.heads++;
    this.runs.set(killerId, run);
    const lost = this.runs.get(victimId);
    if (lost) lost.streak = 0;
    // A fight between a real player and a bot moves the room's bot level: up when the player won it.
    const killerIsBot = this.bots.has(killerId);
    const victimIsBot = this.bots.has(victimId);
    if (killerIsBot !== victimIsBot) this.botLevel = nextBotLevel(this.botLevel, victimIsBot);
  }

  protected revive(sessionId: string, spot: HubRespawnMessage): void {
    super.revive(sessionId, spot);
    const mind = this.bots.get(sessionId);
    if (mind) resetBotMind(mind);
    // Moved by the room (a match starting), not by walking: the shield moves with them.
    const player = this.state.players.get(sessionId);
    const shield = player && this.shields.get(player);
    if (player && shield) {
      shield.x = player.x;
      shield.z = player.z;
    }
  }

  /** Whoever pulls a trigger is playing: their loading shield is over. */
  protected fire(shooterId: string, msg: HubShootMessage): void {
    const shooter = this.state.players.get(shooterId);
    if (shooter) this.shields.delete(shooter);
    super.fire(shooterId, msg);
  }

  /** Still covered by the loading shield: in time, and not yet walked away from where they were put. */
  private shielded(player: HubPlayerT): boolean {
    const shield = this.shields.get(player);
    if (!shield) return false;
    if (Date.now() < shield.until && Math.hypot(player.x - shield.x, player.z - shield.z) <= ARENA_MATCH.shieldLeash) return true;
    this.shields.delete(player);
    return false;
  }

  /* ------------------------------ the rules ------------------------------ */

  protected spawnFor(sessionId: string): HubRespawnMessage {
    const others: { x: number; z: number }[] = [];
    this.state.players.forEach((p, id) => {
      if (id !== sessionId && p.alive) others.push({ x: p.x, z: p.z });
    });
    return safestSpawn(others);
  }

  protected canShoot(_shooter: HubPlayerT): boolean {
    return this.state.phase === "live";
  }

  protected canBeHurt(target: HubPlayerT): boolean {
    return this.state.phase === "live" && !this.shielded(target);
  }

  protected canStandAt(_player: HubPlayerT, x: number, z: number): boolean {
    return onArenaFloor(x, z) && !insideCover(x, z, FLOOR_COVERS);
  }

  protected roversAllowed(): boolean {
    return false;
  }

  protected flightsAllowed(): boolean {
    return false;
  }

  protected covers(): readonly Cover[] {
    return MATCH_COVERS;
  }

  /* ------------------------------ the match ------------------------------ */

  private setPhase(phase: ArenaPhase, lengthMs: number): void {
    this.state.phase = phase;
    this.phaseEndsAt = lengthMs > 0 ? Date.now() + lengthMs : 0;
    this.state.secondsLeft = Math.ceil(lengthMs / 1000);
  }

  /** Everyone to their own spawn, alive and at full health. */
  private placeEveryone(resetScores: boolean): void {
    if (resetScores) this.runs.clear();
    const spawns = arenaSpawns();
    let i = 0;
    this.state.players.forEach((p, id) => {
      if (resetScores) {
        p.kills = 0;
        p.deaths = 0;
      }
      this.revive(id, spawns[i++ % spawns.length]);
    });
  }

  private tick(): void {
    const now = Date.now();
    this.syncBots();
    this.syncDoor();
    const fighters = this.state.players.size;
    const enough = fighters >= ARENA_MATCH.minFighters;
    const timeUp = this.phaseEndsAt > 0 && now >= this.phaseEndsAt;

    switch (this.state.phase as ArenaPhase) {
      case "waiting":
        this.seatWaiting();
        if (this.state.players.size >= ARENA_MATCH.minFighters) this.startCountdown();
        break;
      case "countdown":
        if (!enough) this.setPhase("waiting", 0);
        else if (timeUp) {
          // Back to the spawns for a fair start, then weapons free.
          this.placeEveryone(true);
          this.setPhase("live", ArenaRoom.timings.liveMs);
        }
        break;
      case "live": {
        let top = 0;
        this.state.players.forEach((p) => {
          if (p.kills > top) top = p.kills;
        });
        if (timeUp || top >= ARENA_MATCH.killTarget) this.endMatch(true);
        else if (!enough) this.endMatch(false);
        break;
      }
      case "results":
        if (timeUp) {
          this.seatWaiting();
          if (this.state.players.size >= ARENA_MATCH.minFighters) this.startCountdown();
          else this.setPhase("waiting", 0);
        }
        break;
    }
    if (this.phaseEndsAt > 0) this.state.secondsLeft = Math.max(0, Math.ceil((this.phaseEndsAt - Date.now()) / 1000));
  }

  private startCountdown(): void {
    this.state.winner = "";
    this.seatWaiting();
    this.placeEveryone(true);
    this.setPhase("countdown", ArenaRoom.timings.countdownMs);
  }

  /**
   * `playedOut`: the match reached its time limit or kill target. One that
   * stops because the others left still shows who was ahead, but it earns
   * nothing: otherwise leaving early (or an opponent who does) would be the
   * quickest way to a win.
   */
  private endMatch(playedOut: boolean): void {
    const rows: { id: string; name: string; kills: number; deaths: number }[] = [];
    this.state.players.forEach((p, id) => rows.push({ id, name: p.name, kills: p.kills, deaths: p.deaths }));
    const ranked = rankStandings(rows);
    // Nobody scored: no winner is named.
    this.state.winner = ranked.length > 0 && ranked[0].kills > 0 ? ranked[0].name : "";
    this.setPhase("results", ArenaRoom.timings.resultsMs);
    if (playedOut) this.announce(ranked);
  }

  /** Tell the room how every fighter did, and the site about the ones with an account. */
  private announce(ranked: readonly { id: string; kills: number; deaths: number }[]): void {
    const at = Date.now();
    const matchId = `${this.roomId}.${(++this.matchSeq).toString(36)}.${at.toString(36)}`;
    const lines: Record<string, MatchLine> = {};
    const report: ArenaMatchReport = { matchId, at, fighters: ranked.length, results: [] };
    const sending = reportingEnabled();
    const saved = new Set<string>();
    ranked.forEach((row, i) => {
      const run = this.runs.get(row.id);
      // Never more than the kills on the board (a run can outlive a score that was reset).
      const line: MatchLine = { place: i + 1, kills: row.kills, deaths: row.deaths, bestStreak: Math.min(run?.best ?? 0, row.kills), headshots: Math.min(run?.heads ?? 0, row.kills) };
      lines[row.id] = line;
      const player = this.state.players.get(row.id);
      const wallet = player && !player.bot ? this.tracks.get(player)?.pass?.wallet : undefined;
      if (sending && wallet && !report.results.some((r) => r.wallet === wallet)) {
        report.results.push({ wallet, ...line });
        saved.add(row.id);
      }
    });
    for (const client of this.clients) {
      const msg: ArenaMatchEnd = { matchId, at, fighters: ranked.length, lines, saved: saved.has(client.sessionId) };
      client.send("matchEnd", msg);
    }
    reportMatch(report);
  }
}
