/**
 * Astroworld - the live world (simulated: no wallet, no items, no payments).
 *
 * Server-authoritative like MiningRoom:
 * - every move is checked against the speed cap for the player's mode and
 *   the world disc;
 * - shots are resolved here, not on the shooter's machine: fire rate, range,
 *   muzzle position and the safe zone are all enforced, then the server
 *   raycasts against where it knows everyone is;
 * - chat is length-capped, rate-limited and profanity-masked;
 * - characters must be one of the real NFT designs.
 *
 * Names and characters are display-only for now - tying them to a signed-in
 * wallet's owned NFTs comes with real inventories.
 */
import { Client, Room } from "@colyseus/core";
import { worldCovers, worldDocks } from "../world-covers";
import { verifyPass } from "../pass";
import { schema, t } from "@colyseus/schema";
import { englishDataset, englishRecommendedTransformers, RegExpMatcher, TextCensor } from "obscenity";
import {
  CHAT_BURST,
  CHAT_MAX_LENGTH,
  CHAT_WINDOW_MS,
  characterById,
  cleanText,
  DEFAULT_CHARACTER_ID,
  FIRE_INTERVAL_MS,
  MAG_SIZE,
  RELOAD_MS,
  RELOAD_SLACK_MS,
  HEADSHOT_DAMAGE,
  HUB_MAX_PLAYERS,
  HUB_SPEED,
  inSafeZone,
  inWorld,
  isCharacterId,
  MAX_HP,
  MAX_Y,
  MUZZLE_SLACK,
  NAME_MAX_LENGTH,
  arrivalSpot,
  BOARD_RANGE,
  rayVsPlayer,
  RESPAWN_MS,
  STARPORTS,
  TRAVEL_COOLDOWN_MS,
  shotBlockedAt,
  groundHeight,
  terrainBlockedAt,
  SAFE_RADIUS,
  SHOT_DAMAGE,
  SHOT_RANGE,
  positionAt,
  recordSample,
  rewindFor,
} from "@chimp-arena/shared";
import type {
  PlayerPass,
  HubChatBroadcast,
  HubChatMessage,
  HubJoinOptions,
  HubKillBroadcast,
  HubMode,
  HubModeMessage,
  HubMoveMessage,
  HubRespawnMessage,
  HubTravelBroadcast,
  HubTravelMessage,
  HubShootMessage,
  HubShotBroadcast,
  HubSkinMessage,
  PosSample,
  Cover,
  Vec3,
} from "@chimp-arena/shared";

export const HubPlayer = schema(
  {
    name: t.string().default(""),
    skin: t.string().default(DEFAULT_CHARACTER_ID),
    mode: t.string().default("walk"),
    x: t.number().default(0),
    y: t.number().default(0),
    z: t.number().default(0),
    ry: t.number().default(0),
    pitch: t.number().default(0),
    crouch: t.boolean().default(false),
    hp: t.number().default(MAX_HP),
    alive: t.boolean().default(true),
    kills: t.number().default(0),
    deaths: t.number().default(0),
    // From the player's pass (see shared crews.ts); all "" for a visitor or a player with no crew.
    crew: t.string().default(""),
    crewTag: t.string().default(""),
    crewColor: t.string().default(""),
    /** A fighter the server plays itself (Arena matches). Always shown as a bot on screen. */
    bot: t.boolean().default(false),
  },
  "HubPlayer",
);

export const HubRoomState = schema(
  {
    players: t.map(HubPlayer),
    // Arena match rooms only (see ArenaRoom); the open world leaves these alone.
    /** "" in the open world, else waiting | countdown | live | results. */
    phase: t.string().default(""),
    /** Whole seconds left in the current phase (0 while waiting). */
    secondsLeft: t.number().default(0),
    /** Name of the last match's winner, shown with the results. */
    winner: t.string().default(""),
    killTarget: t.number().default(0),
    /**
     * How long, at the most, a match room shields a fighter whose game is still loading (ms).
     * Above zero it also tells the game that this room wants ARENA_READY; a room without the
     * field (older code) or at zero must never be sent it.
     */
    shieldMs: t.number().default(0),
  },
  "HubRoomState",
);

type HubPlayerT = InstanceType<typeof HubPlayer>;

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const censor = new TextCensor();

function clean(text: string): string {
  return censor.applyTo(text, matcher.getAllMatches(text));
}

const finite = (...v: unknown[]) => v.every((n) => typeof n === "number" && Number.isFinite(n));
const vec = (v: unknown): v is Vec3 => !!v && finite((v as Vec3).x, (v as Vec3).y, (v as Vec3).z);

export interface Track {
  lastMoveAt: number;
  lastTravelAt: number;
  lastShotAt: number;
  /** Rounds left in the magazine, as the server counts them. */
  ammo: number;
  /** Reload finishes at this time (0 = not reloading). */
  reloadUntil: number;
  chatTimes: number[];
  /** Round-trip time to this player, ms (0 until measured). */
  rtt: number;
  pingId: number;
  pingAt: number;
  /** Where they were over the last second, for lag compensation. */
  hist: PosSample[];
  /** Who this is, when they came with a valid pass. Never sent to other players. */
  pass: PlayerPass | null;
}

function newTrack(pass: PlayerPass | null): Track {
  return { lastMoveAt: Date.now(), lastTravelAt: 0, lastShotAt: 0, ammo: MAG_SIZE, reloadUntil: 0, chatTimes: [], rtt: 0, pingId: -1, pingAt: 0, hist: [], pass };
}

/** How often each player's connection is timed. */
const PING_EVERY_MS = 2000;

/** A random spot in the Core, facing roughly outward. */
export function spawnPoint(): HubRespawnMessage {
  const angle = Math.random() * Math.PI * 2;
  const r = SAFE_RADIUS * (0.22 + Math.random() * 0.2);
  return { x: Math.sin(angle) * r, z: Math.cos(angle) * r, ry: angle };
}

/**
 * Hard cap on simultaneous Astroworld instances on this server (x40 players
 * each), so a flood of join requests can't spin up rooms until it falls over.
 */
export const MAX_HUB_ROOMS = Number(process.env.MAX_HUB_ROOMS ?? 25);
/** How long a dropped player's spot is held for them to reconnect. */
export const RECONNECT_SECONDS = 20;
let openRooms = 0;
const liveRooms = new Set<HubRoom>();

/** Open Astroworld instances and players across them (for /health and load tests). */
export function hubStats(): { rooms: number; players: number } {
  let players = 0;
  for (const r of liveRooms) players += r.clients.length;
  return { rooms: liveRooms.size, players };
}

export class HubRoom extends Room<{ state: InstanceType<typeof HubRoomState> }> {
  maxClients = HUB_MAX_PLAYERS;
  /**
   * Seconds a matched player has to open the room connection. The 3D world
   * is heavy to start (on slow phones the page can be busy for a while after
   * matchmaking), so the default window was too short and players got
   * "seat reservation expired".
   */
  seatReservationTimeout = 45;
  private counted = false;

  protected tracks = new WeakMap<HubPlayerT, Track>();
  private chatSeq = 0;
  private pingSeq = 0;
  /** How long a killed player waits to come back. */
  protected respawnMs: number = RESPAWN_MS;

  /* ---- what a different kind of room (an Arena match) can change ---- */

  /** Where a player appears when they join or come back from a kill. */
  protected spawnFor(_sessionId: string): HubRespawnMessage {
    return spawnPoint();
  }
  /** May this player fire right now? (The Core is a safe zone.) */
  protected canShoot(shooter: HubPlayerT): boolean {
    return !inSafeZone(shooter.x, shooter.z);
  }
  /** Can this player be hurt right now? Players in the Core can't, even from outside it. */
  protected canBeHurt(target: HubPlayerT): boolean {
    return !inSafeZone(target.x, target.z);
  }
  /** May this player stand at (x, z)? */
  protected canStandAt(_player: HubPlayerT, _x: number, _z: number): boolean {
    return true;
  }
  protected roversAllowed(): boolean {
    return true;
  }
  protected flightsAllowed(): boolean {
    return true;
  }
  /** What stops bullets here. */
  protected covers(): readonly Cover[] {
    return worldCovers();
  }
  /** A shot landed (the target may have just died). */
  protected onHit(_shooterId: string, _targetId: string): void {}
  /** Someone was killed. */
  protected onKilled(_killerId: string, _victimId: string, _headshot: boolean): void {}

  onCreate(): void {
    if (openRooms >= MAX_HUB_ROOMS) throw new Error("Astroworld is full right now - try again in a minute");
    openRooms++;
    this.counted = true;
    liveRooms.add(this);
    this.state = new HubRoomState();

    this.onMessage("move", (client, msg: HubMoveMessage) => {
      const player = this.state.players.get(client.sessionId);
      const track = player && this.tracks.get(player);
      if (!player || !track || !player.alive) return;
      if (!finite(msg?.x, msg?.z, msg?.ry)) return;
      if (!inWorld(msg.x, msg.z)) return;

      const now = Date.now();
      const elapsed = Math.max(0, (now - track.lastMoveAt) / 1000);
      const maxDist = HUB_SPEED[player.mode as HubMode] * elapsed + 0.5; // slack for network jitter
      if (Math.hypot(msg.x - player.x, msg.z - player.z) > maxDist) return;
      if (!this.canStandAt(player, msg.x, msg.z)) return;

      player.x = msg.x;
      player.z = msg.z;
      player.ry = msg.ry;
      player.y = finite(msg.y) ? Math.min(Math.max(msg.y!, 0), MAX_Y) : 0;
      player.pitch = finite(msg.pitch) ? Math.min(Math.max(msg.pitch!, -1.4), 1.4) : 0;
      player.crouch = msg.crouch === true && player.mode === "walk";
      track.lastMoveAt = now;
      recordSample(track.hist, { t: now, x: player.x, y: player.y, z: player.z, crouch: player.crouch });
    });

    // Time every connection, so shots can be checked against what the
    // shooter saw (see shared/lag.ts). A client that never answers is simply
    // not compensated.
    this.onMessage("pong", (client, id: unknown) => {
      const player = this.state.players.get(client.sessionId);
      const track = player && this.tracks.get(player);
      if (!track || id !== track.pingId) return;
      const sample = Date.now() - track.pingAt;
      track.rtt = track.rtt > 0 ? track.rtt * 0.7 + sample * 0.3 : Math.max(1, sample);
      track.pingId = -1;
    });
    this.clock.setInterval(() => {
      const now = Date.now();
      for (const client of this.clients) {
        const player = this.state.players.get(client.sessionId);
        const track = player && this.tracks.get(player);
        if (!track) continue;
        track.pingId = ++this.pingSeq;
        track.pingAt = now;
        client.send("ping", track.pingId);
      }
    }, PING_EVERY_MS);

    this.onMessage("travel", (client, msg: HubTravelMessage) => this.travel(client, msg));

    this.onMessage("mode", (client, msg: HubModeMessage) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !player.alive) return;
      if (msg?.mode === "walk" || (msg?.mode === "rover" && this.roversAllowed())) player.mode = msg.mode;
    });

    this.onMessage("skin", (client, msg: HubSkinMessage) => {
      const player = this.state.players.get(client.sessionId);
      if (player && isCharacterId(msg?.skin)) player.skin = msg.skin;
    });

    this.onMessage("shoot", (client, msg: HubShootMessage) => this.fire(client.sessionId, msg));
    this.onMessage("reload", (client) => {
      const player = this.state.players.get(client.sessionId);
      const track = player && this.tracks.get(player);
      if (!track || track.reloadUntil !== 0 || track.ammo >= MAG_SIZE) return;
      track.reloadUntil = Date.now() + RELOAD_MS;
    });

    this.onMessage("chat", (client, msg: HubChatMessage) => {
      const player = this.state.players.get(client.sessionId);
      const track = player && this.tracks.get(player);
      if (!player || !track) return;
      const text = cleanText(msg?.text, CHAT_MAX_LENGTH);
      if (!text) return;

      const now = Date.now();
      track.chatTimes = track.chatTimes.filter((at) => now - at < CHAT_WINDOW_MS);
      if (track.chatTimes.length >= CHAT_BURST) return; // spamming - drop silently
      track.chatTimes.push(now);

      const line: HubChatBroadcast = {
        id: `${this.roomId}-${++this.chatSeq}`,
        from: client.sessionId,
        name: player.name,
        color: characterById(player.skin).glow,
        crewTag: player.crewTag,
        crewColor: player.crewColor,
        text: clean(text),
        at: now,
      };
      this.broadcast("chat", line);
    });
  }

  /**
   * Fly a player between starports. Only from a ship: within BOARD_RANGE of a
   * starport pad or a dock lot, alive, on foot, not too soon after the last
   * flight. The server moves them, so nobody can teleport by faking moves.
   */
  private travel(client: Client, msg: HubTravelMessage): void {
    const player = this.state.players.get(client.sessionId);
    const track = player && this.tracks.get(player);
    if (!player || !track || !player.alive || player.mode !== "walk" || !this.flightsAllowed()) return;
    const dest = STARPORTS.find((s) => s.id === msg?.to);
    if (!dest) return;
    const now = Date.now();
    if (now - track.lastTravelAt < TRAVEL_COOLDOWN_MS) return;
    const near = (x: number, z: number) => Math.hypot(player.x - x, player.z - z) <= BOARD_RANGE;
    const from = STARPORTS.find((s) => near(s.x, s.z));
    if (!from && !worldDocks().some((d) => near(d.x, d.z))) return;
    if (from?.id === dest.id) return;

    const spot = arrivalSpot(dest);
    player.x = spot.x;
    player.z = spot.z;
    player.y = 0;
    player.ry = spot.ry;
    track.lastTravelAt = now;
    track.lastMoveAt = now;
    track.hist.length = 0;
    const arrived: HubTravelBroadcast = { to: dest.id, name: dest.name, ...spot };
    client.send("travel", arrived);
  }

  /**
   * One pull of the trigger. Every shot in the game comes through here,
   * whoever fires it: a real player's message or a bot the server is playing.
   */
  protected fire(shooterId: string, msg: HubShootMessage): void {
    const shooter = this.state.players.get(shooterId);
    const track = shooter && this.tracks.get(shooter);
    if (!shooter || !track || !shooter.alive || shooter.mode !== "walk") return;
    if (!vec(msg?.o) || !vec(msg?.d)) return;
    if (!this.canShoot(shooter)) return; // weapons are holstered in the Core

    const now = Date.now();
    if (now - track.lastShotAt < FIRE_INTERVAL_MS) return;
    // Ammo, counted here so a modified client can't fire forever.
    if (track.reloadUntil !== 0) {
      if (now < track.reloadUntil - RELOAD_SLACK_MS) return;
      track.ammo = MAG_SIZE;
      track.reloadUntil = 0;
    }
    if (track.ammo <= 0) {
      track.reloadUntil = now + RELOAD_MS;
      return;
    }
    track.ammo--;
    track.lastShotAt = now;

    // The shot must start at (roughly) the shooter, not wherever they claim.
    const { o } = msg;
    const shooterGround = groundHeight(shooter.x, shooter.z);
    if (Math.hypot(o.x - shooter.x, o.z - shooter.z) > MUZZLE_SLACK || o.y < shooterGround - 0.5 || o.y > shooterGround + MAX_Y + 3) return;
    const len = Math.hypot(msg.d.x, msg.d.y, msg.d.z);
    if (len < 1e-6) return;
    const d = { x: msg.d.x / len, y: msg.d.y / len, z: msg.d.z / len };

    // Buildings stop bullets: nobody behind a wall can be hit through it.
    const wall = Math.min(shotBlockedAt(o, d, this.covers(), SHOT_RANGE), terrainBlockedAt(o, d, SHOT_RANGE));
    // Lag compensation: check the shot against where each target was when
    // the shooter fired, not where they have moved to since.
    const rewind = rewindFor(track.rtt);
    let best: { id: string; t: number; head: boolean } | null = null;
    this.state.players.forEach((target, id) => {
      if (id === shooterId || !target.alive) return;
      const rover = target.mode === "rover";
      const past = rewind > 0 ? positionAt(this.tracks.get(target)?.hist ?? [], now - rewind) : null;
      const at = past ?? target;
      const ty = groundHeight(at.x, at.z) + at.y;
      const hit = rayVsPlayer(o, d, { x: at.x, y: ty, z: at.z }, rover ? 1.7 : 0.55, rover ? 2.2 : at.crouch ? 1.45 : 1.95);
      if (hit && hit.t <= wall && (!best || hit.t < best.t)) best = { id, t: hit.t, head: hit.head && !rover };
    });

    const hitInfo = best as { id: string; t: number; head: boolean } | null;
    const reach = hitInfo ? hitInfo.t : wall;
    const shot: HubShotBroadcast = {
      from: shooterId,
      o,
      end: { x: o.x + d.x * reach, y: o.y + d.y * reach, z: o.z + d.z * reach },
      hit: null,
    };

    if (hitInfo) {
      const target = this.state.players.get(hitInfo.id)!;
      // Players standing in the Core can't be hurt, even from outside it.
      if (this.canBeHurt(target)) {
        shot.hit = hitInfo.id;
        target.hp = Math.max(0, target.hp - (hitInfo.head ? HEADSHOT_DAMAGE : SHOT_DAMAGE));
        this.onHit(shooterId, hitInfo.id);
        if (target.hp === 0) this.kill(shooter, shooterId, target, hitInfo.id, hitInfo.head);
      }
    }
    this.broadcast("shot", shot);
  }

  private kill(killer: HubPlayerT, killerId: string, victim: HubPlayerT, victimId: string, headshot: boolean): void {
    killer.kills++;
    victim.deaths++;
    victim.alive = false;
    const line: HubKillBroadcast = { killer: killerId, killerName: killer.name, victim: victimId, victimName: victim.name, headshot };
    this.broadcast("kill", line);
    this.onKilled(killerId, victimId, headshot);

    this.clock.setTimeout(() => {
      // Already back (an Arena match restarted and placed everyone).
      if (this.state.players.get(victimId)?.alive === false) this.revive(victimId, this.spawnFor(victimId));
    }, this.respawnMs);
  }

  /** Put a player at `spot`, alive, full health, full magazine, and tell their client. */
  protected revive(sessionId: string, spot: HubRespawnMessage): void {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    player.x = spot.x;
    player.z = spot.z;
    player.ry = spot.ry;
    player.y = 0;
    player.mode = "walk";
    player.hp = MAX_HP;
    player.alive = true;
    const track = this.tracks.get(player);
    if (track) {
      track.lastMoveAt = Date.now();
      track.ammo = MAG_SIZE;
      track.reloadUntil = 0;
      track.hist.length = 0;
    }
    this.clients.getById(sessionId)?.send("respawn", spot);
  }

  /**
   * `pass` is for rooms that checked it earlier (an Arena spectator given a
   * fighter's place minutes after joining, when the pass itself has expired).
   */
  onJoin(client: Client, options?: HubJoinOptions, pass: PlayerPass | null = verifyPass(options?.pass)): void {
    const player = new HubPlayer();
    const name = cleanText(options?.name, NAME_MAX_LENGTH);
    // A pass carries the handle the site vouches for; otherwise it is whatever the visitor typed.
    player.name = pass ? pass.handle : name && !matcher.hasMatch(name) ? name : `Chimp-${client.sessionId.slice(0, 4)}`;
    if (pass?.crew) {
      player.crew = pass.crew.slug;
      player.crewTag = pass.crew.tag;
      player.crewColor = pass.crew.color;
    }
    if (isCharacterId(options?.skin)) player.skin = options.skin;

    // Coming back from an Arena match: step out at the Arena's landing pad, not across the map in the Core.
    const arenaPad = options?.at === "arena" ? STARPORTS.find((s) => s.id === "arena") : undefined;
    const spot = arenaPad ? arrivalSpot(arenaPad) : this.spawnFor(client.sessionId);
    player.x = spot.x;
    player.z = spot.z;
    player.ry = spot.ry;

    this.state.players.set(client.sessionId, player);
    this.tracks.set(player, newTrack(pass));
  }

  /**
   * Put a fighter in the world that the server plays itself. It has a body,
   * a rifle and a magazine like anyone else, and no connection: the room
   * that added it moves it and fires for it (through `fire`, so the same
   * rules apply).
   */
  protected addBot(id: string, name: string, skin: string, spot: HubRespawnMessage): HubPlayerT {
    const player = new HubPlayer();
    player.name = name;
    player.bot = true;
    if (isCharacterId(skin)) player.skin = skin;
    player.x = spot.x;
    player.z = spot.z;
    player.ry = spot.ry;
    this.state.players.set(id, player);
    this.tracks.set(player, newTrack(null));
    return player;
  }

  /**
   * Unexpected disconnect (phone switching networks, Wi-Fi blip): keep the
   * player in the world and hold their place for RECONNECT_SECONDS. The
   * client SDK reconnects on its own; if it doesn't make it, onLeave runs.
   */
  onDrop(client: Client): void {
    // Rejects with "not joined" when the drop hits a client that was itself
    // still (re)connecting - e.g. a reconnect attempt that dropped again on a
    // bad network. Nothing to hold then: the player leaves and the client
    // joins fresh (see the client's auto-rejoin).
    this.allowReconnection(client, RECONNECT_SECONDS).catch(() => {});
  }

  onReconnect(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    const track = player && this.tracks.get(player);
    if (track) track.lastMoveAt = Date.now();
  }

  /** Left for good: closed the page, or the reconnect window ran out. */
  onLeave(client: Client): void {
    this.state.players.delete(client.sessionId);
  }

  onDispose(): void {
    liveRooms.delete(this);
    if (this.counted) openRooms--;
  }
}
