"use client";

/**
 * Astroworld - live multiplayer third-person world (simulated: no wallet, no
 * items, no payments). Talks to the Colyseus "hub" room in server/.
 *
 * - Everyone is one of the real Astrochimpz NFT characters, rigged and animated.
 * - Every property from the property market stands in the world as its own
 *   building with its art, name and owner.
 * - The Core is a safe zone; out in the districts it's a shooter: mouse aim,
 *   over-the-shoulder camera, aim-down-sights, sprint/crouch/jump, recoil,
 *   reloads. Hits are decided by the server, never by the shooter's machine.
 */

import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html } from "./drei-html";
import { hasInterior, keepCameraInRoom, placeInteriors, pushOutOfWalls } from "./interiors";
import * as THREE from "three";
import { Callbacks, Client, CloseCode, type Room } from "@colyseus/sdk";
import {
  arenaCovers,
  arenaMatchCovers,
  landmarkCovers,
  buildingCover,
  groundHeight,
  terrainBlockedAt,
  ARENA_READY,
  inArena,
  type Cover,
  shotBlockedAt,
  CHARACTERS,
  CHAT_MAX_LENGTH,
  characterById,
  characterForNftName,
  DEFAULT_CHARACTER_ID,
  DISTRICTS,
  FIRE_INTERVAL_MS,
  GRAVITY,
  HUB_SPEED,
  inSafeZone,
  MAG_SIZE,
  RELOAD_MS,
  isCharacterId,
  JUMP_VELOCITY,
  layoutProperties,
  MAX_HP,
  MOVE_SPEED,
  rayVsPlayer,
  SAFE_RADIUS,
  SHOT_RANGE,
  TIER_COLOR,
  TIER_LABEL,
  WORLD_RADIUS,
  CORE_ZONE,
  type CharacterLook,
  type HubChatBroadcast,
  type ArenaMatchEnd,
  type HubKillBroadcast,
  type HubMode,
  type HubRespawnMessage,
  type HubTravelBroadcast,
  type HubShotBroadcast,
  type Placement,
} from "@chimp-arena/shared";
import { idlePose, type PoseInput } from "./chimp-rig";
import { CharacterBody, fetchModelIndex, ModelIndexContext, preloadCharacter, type ModelIndex } from "./character-body";
import { Building, type WorldProperty } from "./buildings";
import { GameBloom, bloomAllowed } from "./bloom";
import { ModelErrorBoundary } from "./model-error-boundary";
import { DISTRICT_HALF, SHOWROOM, STATIC_COLLIDERS, WorldBackdrop, WorldLighting, WorldScenery } from "./world";
import { leaveGame, markStage, noteProblem, noteSettings, rememberSafe, setGraphicsStats } from "./load-report";
import { endTalk, npcPositions, Npcs, playerPosition, npcTalkStore, toggleTalk, trackPlayerForNpcs } from "./npcs";
import { NpcHud, type NpcContext } from "./npc-dialog";
import { registerProperties } from "./property-panel";
import { Astroburger, ASTROBURGER_COVERS } from "./astroburger";
import { FlightOverlay, Starports, STARPORT_COVERS } from "./starports";
import { Roadside, ROADSIDE_COVERS } from "./roadside";
import { WildLandmarks } from "./landmarks";
import { GrandPrix, RaceHud, trackRacer } from "./grand-prix";
import { WorldMap } from "./world-map";
import { ArrowLeft, Camera, Car, Crosshair, Footprints, Map as MapIcon, Maximize, Menu, MessageCircle, MessageSquareText, Settings, Sparkle, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { audioStore, setMuted, sfx, startAudio } from "./audio";
import { Briefing, Story } from "./story";
import { ObjectiveMarker, ObjectiveTracker } from "./objective";
import { Arena, arenaShot, TrialHud } from "./arena";
import { ArenaMatchCover, ArenaMatchHud, fireAllowed, isWatching, matchRoom, OPEN_WORLD, SpectatorCam, wantsReady, type Venue } from "./arena-match";
import { adjustRep, HIDEOUT, isDone, storyStore } from "./story-state";
import { fetchNews, NEWS_SPOTS, NewsKiosk, type NewsIndex } from "./news";
import { exchangeColliders } from "./items";
import { Effects, fx, RoverModel } from "./fx";
import { GearModel, preloadGear } from "./gear";
import { autoDropToLow, nextChoice, quality, qualityStore, setQualityChoice } from "./quality";
import { ShaderGate } from "./shader-gate";
import { loadCount, loadingScreenUp, setLoadingScreen, useSceneSettled } from "./scene-ready";
import { LoadingBar } from "./loading-bar";
import { keepServerWarm, SERVER_URL } from "./server-url";
import { distanceToViewer, inSight } from "./nearby";
import { LightBudget } from "./light-budget";
import { BotTag, CrewTag } from "./crew-tag";
import { StaticMatrices } from "./static-matrices";
import { gunFeel } from "./gun-feel";
import { DrivenRover, ShowroomLot, ShowroomStar, SkyTraffic } from "./vehicles";
import { inputMode, useTouchMode } from "./input-mode";
import { AIM_ASSIST, nearestToCrosshair, type AssistTarget } from "./aim-assist";
import { emptyTouchInput, TouchControls, useFullscreen, usePhoneScreen, type TouchInput } from "./touch-controls";
import { DoorCam, FrontDoor } from "./front-door";
import { ArenaRadar, ControlsCard, KillToast } from "./match-feel";
import { HitFeedback, hitFeedback, landedOnHead } from "./hit-feedback";
import { matchEnded, openCareer } from "./career";
import { FeedbackButton, FeedbackForm } from "./feedback";

const SHOWROOM_ROVER = <ShowroomStar fallback={<RoverModel color="#a855f7" />} />;
const SHOWROOM_LOT = <ShowroomLot />;

const SKIN_KEY = "astroworld:skin";

/** Client-side copy of the server's HubPlayer schema fields. */
interface NetPlayer {
  name: string;
  skin: string;
  mode: string;
  x: number;
  y: number;
  z: number;
  ry: number;
  pitch: number;
  crouch: boolean;
  hp: number;
  alive: boolean;
  kills: number;
  deaths: number;
  crewTag: string;
  crewColor: string;
  /** A fighter the server plays (Arena matches). */
  bot: boolean;
}

interface HubState {
  players: Map<string, NetPlayer>;
}

type Status = "connecting" | "online" | "offline";

const SEND_EVERY_MS = 66;
const BUBBLE_MS = 6000;
const ROVER_TURN = 1.7;
const ROVER_SPEED = HUB_SPEED.rover * 0.92;
const LOOK_SENS = 0.0022;
/** Radians per pixel of finger travel: a thumb sweep across half a phone screen is about a quarter turn. */
const TOUCH_LOOK_SENS = 0.0048;
/** Buildings within this range show their sign and load their art. */
const NEAR_DISTANCE = 55;
/** Most property signs shown at once (nearest first). */
const MAX_NEAR = 5;

/* ============================== local storage ============================== */

function loadSkin(): string {
  try {
    // Only designs on the current roster (retired styles fall back to the default).
    const saved = localStorage.getItem(SKIN_KEY);
    return isCharacterId(saved) ? saved : DEFAULT_CHARACTER_ID;
  } catch {
    return DEFAULT_CHARACTER_ID;
  }
}
function saveSkin(id: string) {
  try {
    localStorage.setItem(SKIN_KEY, id);
  } catch {
    /* private mode - fine, it just won't be remembered */
  }
}

/* ============================== shared input ============================== */

/** HUD values the controller reports when they change. */
/** Camera: over the shoulder, first person, or a free orbit in front of you (see your face). */
export type CamView = "third" | "first" | "face";
const NEXT_VIEW: Record<CamView, CamView> = { third: "first", first: "face", face: "third" };

interface LocalHud {
  view: CamView;
  ammo: number;
  reloading: boolean;
  aiming: boolean;
  armed: boolean;
  locked: boolean;
  zone: string;
  crouch: boolean;
}

/* ============================== remote players ============================== */

function NameTag({
  name,
  crewTag,
  crewColor,
  bot = false,
  look,
  bubble,
  height,
  hp,
  showHp,
  hidden = false,
}: {
  name: string;
  crewTag?: string;
  crewColor?: string;
  bot?: boolean;
  look: CharacterLook;
  bubble?: string;
  height: number;
  hp: number;
  showHp: boolean;
  /** Hide without unmounting - drei's Html can't safely unmount mid-render. */
  hidden?: boolean;
}) {
  const tier = TIER_COLOR[look.tier];
  return (
    <Html position={[0, height, 0]} center distanceFactor={12} zIndexRange={[10, 0]} style={{ pointerEvents: "none", display: hidden ? "none" : undefined }}>
      <div className="flex flex-col items-center gap-1 whitespace-nowrap">
        {bubble && <div className="max-w-[220px] whitespace-normal rounded-lg bg-black/80 px-2 py-1 text-center text-xs text-white shadow">{bubble}</div>}
        <div className="flex items-center gap-1.5 rounded py-0.5 pl-0.5 pr-2 text-white" style={{ background: "rgba(10,8,20,0.8)", borderBottom: `2px solid ${tier}` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={look.face} alt="" className="h-6 w-6 rounded-sm object-cover" style={{ outline: `1px solid ${tier}` }} />
          <div className="leading-tight">
            <div className="text-[11px] font-semibold">
              <CrewTag tag={crewTag} color={crewColor} />
              {name}
              <BotTag bot={bot} />
            </div>
            <div className="text-[8px] font-bold uppercase tracking-wider" style={{ color: tier }}>
              {look.name} · {TIER_LABEL[look.tier]}
            </div>
          </div>
        </div>
        {showHp && (
          <div className="h-1 w-14 overflow-hidden rounded bg-black/60">
            <div className="h-full bg-red-500" style={{ width: `${(hp / MAX_HP) * 100}%` }} />
          </div>
        )}
      </div>
    </Html>
  );
}

function RemoteChimp({ player, bubble }: { player: NetPlayer; bubble?: string }) {
  const group = useRef<THREE.Group>(null);
  const pose = useRef<PoseInput>(idlePose());
  const placed = useRef(false);
  const [view, setView] = useState(() => ({ skin: player.skin, mode: player.mode, alive: player.alive, hp: player.hp, armed: false }));
  const look = characterById(view.skin);

  useFrame((_, rawDt) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.max(rawDt, 1e-3);
    const armed = player.mode === "walk" && !inSafeZone(player.x, player.z);
    if (player.skin !== view.skin || player.mode !== view.mode || player.alive !== view.alive || player.hp !== view.hp || armed !== view.armed) {
      setView({ skin: player.skin, mode: player.mode, alive: player.alive, hp: player.hp, armed });
    }
    if (!placed.current) {
      g.position.set(player.x, groundHeight(player.x, player.z) + player.y, player.z);
      g.rotation.y = player.ry;
      placed.current = true;
    }
    const k = 1 - Math.exp(-14 * dt);
    const px = g.position.x;
    const pz = g.position.z;
    g.position.x += (player.x - px) * k;
    g.position.z += (player.z - pz) * k;
    const groundHere = groundHeight(g.position.x, g.position.z);
    g.position.y += (groundHeight(player.x, player.z) + player.y - g.position.y) * k;
    let dr = player.ry - g.rotation.y;
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    g.rotation.y += dr * k;

    const vx = (g.position.x - px) / dt;
    const vz = (g.position.z - pz) / dt;
    const p = pose.current;
    p.speed = Math.hypot(vx, vz);
    p.forward = vx * Math.sin(g.rotation.y) + vz * Math.cos(g.rotation.y);
    p.strafe = vx * Math.cos(g.rotation.y) - vz * Math.sin(g.rotation.y);
    p.y = Math.max(0, g.position.y - groundHere);
    p.crouch = player.crouch;
    p.pitch = player.pitch;
    p.armed = armed && player.alive;
    p.dead = !player.alive;
    p.seated = player.mode === "rover";
    p.sinceShot += dt;
  });

  useEffect(
    () =>
      fx.on((e) => {
        // Kick the rifle back when this player's shots arrive.
        if (e.kind === "flash" && group.current && Math.hypot(e.at.x - group.current.position.x, e.at.z - group.current.position.z) < 2.5) {
          pose.current.sinceShot = 0;
        }
      }),
    [],
  );

  const getPose = useCallback(() => pose.current, []);
  const rover = view.mode === "rover";
  return (
    <group ref={group}>
      {rover && <DrivenRover fallback={<RoverModel color={look.glow} />} />}
      {/* the driver rides inside the rover */}
      <group visible={!rover}>
        <CharacterBody look={look} pose={getPose} />
      </group>
      <NameTag name={player.name} crewTag={player.crewTag} crewColor={player.crewColor} bot={player.bot} look={look} bubble={bubble} height={rover ? 3.3 : 2.45} hp={view.hp} showHp={view.armed && view.hp < MAX_HP} hidden={!view.alive} />
    </group>
  );
}

/* ============================== local player ============================== */

interface LocalState {
  fov: number;
  x: number;
  z: number;
  y: number;
  vy: number;
  yaw: number;
  pitch: number;
  heading: number;
  crouch: boolean;
  ammo: number;
  reloadUntil: number;
  lastShot: number;
  firing: boolean;
  aiming: boolean;
  camInit: boolean;
  /** Metres walked since the last footstep sound. */
  stepDist: number;
  view: CamView;
  /** Face view: camera angle around the player (0 = straight in front) and its height angle. */
  orbit: number;
  orbitPitch: number;
  lastSent: { at: number; x: number; z: number; ry: number; y: number; pitch: number; crouch: boolean };
  hud: LocalHud;
}

function zoneAt(x: number, z: number): string {
  if (inSafeZone(x, z)) return CORE_ZONE;
  const d = DISTRICTS.find((dd) => Math.abs(x - dd.x) < DISTRICT_HALF && Math.abs(z - dd.z) < DISTRICT_HALF);
  return d ? d.zone : "Wastes";
}

interface LocalCtx {
  st: LocalState;
  keys: Set<string>;
  touch: TouchInput;
  me: NetPlayer;
  mode: HubMode;
  camera: THREE.Camera;
  el: HTMLElement;
  room: Room;
  colliders: Cover[];
  group: THREE.Group | null;
  /** The local character's body (hidden in first person). */
  body: THREE.Group | null;
  /** First-person rifle, placed in front of the camera each frame. */
  viewRifle: THREE.Group | null;
  pose: PoseInput;
  look: CharacterLook;
  onHud: (h: LocalHud) => void;
}

const vrOffset = new THREE.Vector3();
const assistDir = new THREE.Vector3();
const assistSelf = new THREE.Vector3();
/** Hold the first-person rifle at the bottom right of the view (centred when aiming), with a little recoil. */
function placeViewRifle(g: THREE.Group, camera: THREE.Camera, show: boolean, aiming: boolean, sinceShot: number) {
  g.visible = show;
  if (!show) return;
  const kick = Math.max(0, 0.06 - sinceShot * 0.6);
  vrOffset.set(aiming ? 0 : 0.22, aiming ? -0.16 : -0.24, -0.55 + kick).applyQuaternion(camera.quaternion);
  g.position.copy(camera.position).add(vrOffset);
  g.quaternion.copy(camera.quaternion);
}

/** One frame of the local player: input -> movement -> shooting -> network -> camera -> HUD. */
function stepLocal(c: LocalCtx, rawDt: number) {
  const { keys: keySet, touch, me, mode, camera, el, room, colliders, pose: poseIn, look, onHud } = c;
  const dt = Math.min(rawDt, 0.1);
  const st = c.st;
  const k = keySet;
      const now = performance.now();
  const alive = me.alive;
  const rover = mode === "rover";

  const aiming = (st.aiming || touch.aim) && !rover && alive;

  // Touch aim assist (aim-assist.ts): who, if anyone, is near the crosshair right now?
  let assist: AssistTarget | null = null;
  if (AIM_ASSIST.on && inputMode.get() && alive && !rover && st.view !== "face" && !inSafeZone(st.x, st.z)) {
    const others: { x: number; y: number; z: number }[] = [];
    (room.state as HubState).players?.forEach((p, id) => {
      if (id === room.sessionId || !p.alive) return;
      others.push({ x: p.x, y: groundHeight(p.x, p.z) + p.y + (p.mode === "rover" ? 1.4 : 1.15), z: p.z });
    });
    if (others.length > 0) {
      camera.getWorldDirection(assistDir);
      const selfDist = camera.position.distanceTo(assistSelf.set(st.x, groundHeight(st.x, st.z) + st.y + 1.4, st.z));
      assist = nearestToCrosshair(camera.position, assistDir, others, selfDist + 0.5, SHOT_RANGE + selfDist);
    }
  }

  // Touch look (slower while aiming, like the mouse, and when the crosshair is near a target).
  const lookK = TOUCH_LOOK_SENS * (aiming ? 0.55 : 1) * (assist && assist.angle < AIM_ASSIST.slowCone ? AIM_ASSIST.slow : 1);
  if (st.view === "face" && !rover) {
    // Face view: the drag swings the camera around you; you don't turn.
    st.orbit -= touch.look.dx * lookK;
    st.orbitPitch = THREE.MathUtils.clamp(st.orbitPitch + touch.look.dy * lookK, -0.5, 1.1);
  } else {
    st.yaw -= touch.look.dx * lookK;
    st.pitch = THREE.MathUtils.clamp(st.pitch - touch.look.dy * lookK, -1.2, 1.2);
  }
  touch.look.dx = 0;
  touch.look.dy = 0;

  // Touch taps: crouch, camera, reload (the keyboard does these in its key handler).
  if (touch.crouch) {
    touch.crouch = false;
    if (!rover && alive) st.crouch = !st.crouch;
  }
  if (touch.view) {
    touch.view = false;
    st.view = NEXT_VIEW[st.view];
    st.orbit = 0;
    st.orbitPitch = 0.1;
  }
  if (touch.reload) {
    touch.reload = false;
    if (alive && !rover && st.ammo < MAG_SIZE && now > st.reloadUntil) {
      st.reloadUntil = now + RELOAD_MS;
      room.send("reload");
      sfx.reload();
    }
  }

  let fwd = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0) - touch.move.y;
  let strafe = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0) + touch.move.x;
  fwd = THREE.MathUtils.clamp(fwd, -1, 1);
  strafe = THREE.MathUtils.clamp(strafe, -1, 1);
  if (!alive) fwd = strafe = 0;

  let speedNow = 0;
  let forwardNow = 0;
  let strafeNow = 0;
  if (rover) {
    // Tank controls; the camera swings in behind the rover's heading.
    st.heading -= strafe * ROVER_TURN * dt * (fwd < 0 ? -1 : 1);
    const v = fwd * ROVER_SPEED * (fwd < 0 ? 0.5 : 1);
    st.x += Math.sin(st.heading) * v * dt;
    st.z += Math.cos(st.heading) * v * dt;
    let dy = st.heading - st.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    st.yaw += dy * (1 - Math.exp(-4 * dt));
    speedNow = Math.abs(v);
    st.y = 0;
    st.vy = 0;
  } else {
    const sprint = (k.has("shift") && fwd > 0 && !aiming && !st.crouch) || (touch.move.y < -0.95 && !aiming);
    const pace = st.crouch ? MOVE_SPEED.crouch : aiming ? MOVE_SPEED.aim : sprint ? MOVE_SPEED.sprint : MOVE_SPEED.walk;
    const len = Math.hypot(fwd, strafe);
    const mx = len > 1 ? strafe / len : strafe;
    const mz = len > 1 ? fwd / len : fwd;
    // Camera-relative: forward is where you look, strafe is to the right.
    const sin = Math.sin(st.yaw);
    const cos = Math.cos(st.yaw);
    const vx = (sin * mz - cos * mx) * pace;
    const vz = (cos * mz + sin * mx) * pace;
    st.x += vx * dt;
    st.z += vz * dt;
    speedNow = Math.hypot(vx, vz);
    forwardNow = mz * pace;
    strafeNow = -mx * pace; // the body's own left is positive; the stick's right is
    st.heading = st.yaw;
    if (st.y <= 0.001 && speedNow > 0.5) {
      st.stepDist += speedNow * dt;
      const stride = st.crouch ? 1.4 : 2.1;
      if (st.stepDist >= stride) {
        st.stepDist = 0;
        sfx.step(speedNow > 7);
      }
    }

    // Jump + gravity.
    if ((k.has(" ") || touch.jump) && st.y <= 0.001 && alive) {
      st.vy = JUMP_VELOCITY;
      st.crouch = false;
      sfx.jump();
    }
    touch.jump = false;
    st.vy -= GRAVITY * dt;
    st.y = Math.max(0, st.y + st.vy * dt);
    if (st.y === 0) st.vy = 0;
  }

  // World edge and solid buildings.
  const r = Math.hypot(st.x, st.z);
  if (r > WORLD_RADIUS - 1) {
    st.x *= (WORLD_RADIUS - 1) / r;
    st.z *= (WORLD_RADIUS - 1) / r;
  }
  const bodyR = rover ? 1.8 : 0.5;
  for (const [cx, cz, cr] of colliders) {
    const dx = st.x - cx;
    const dz = st.z - cz;
    const d = Math.hypot(dx, dz);
    const min = cr + bodyR;
    if (d < min && d > 1e-6) {
      st.x = cx + (dx / d) * min;
      st.z = cz + (dz / d) * min;
    }
  }
  pushOutOfWalls(st, bodyR); // walk-in buildings: real walls and a door (interiors.ts)

  // If the server disagrees by a lot (rejected moves, lag), trust it.
  if (alive && Math.hypot(me.x - st.x, me.z - st.z) > 6 && now - st.lastSent.at > 600) {
    st.x = me.x;
    st.z = me.z;
  }

  const gy = groundHeight(st.x, st.z);
  const g = c.group;
  if (g) {
    g.position.set(st.x, gy + st.y, st.z);
    g.rotation.y = st.heading;
  }

  const armed = !rover && alive && !inSafeZone(st.x, st.z);

  // Reload / fire.
  if (st.reloadUntil !== 0 && now >= st.reloadUntil) {
    st.ammo = MAG_SIZE;
    st.reloadUntil = 0;
  }
  const reloading = st.reloadUntil !== 0;
  const camDir = new THREE.Vector3();
  camera.getWorldDirection(camDir);
  if ((st.firing || touch.fire) && armed && fireAllowed(room) && st.view !== "face" && !reloading && now - st.lastShot >= FIRE_INTERVAL_MS + 5) {
    if (st.ammo <= 0) {
      st.reloadUntil = now + RELOAD_MS;
      room.send("reload");
      sfx.dry();
      sfx.reload();
    } else {
      st.lastShot = now;
      st.ammo--;
      poseIn.sinceShot = 0;
      const spread = aiming ? 0.004 : st.crouch ? 0.012 : 0.022 + Math.min(speedNow, 9) * 0.004;
      // Touch: a shot fired with the crosshair almost on someone is pulled onto them (aim-assist.ts).
      const pulled = touch.fire && assist !== null && assist.angle < AIM_ASSIST.pullCone;
      const aimDir = pulled && assist ? assist.point.clone().sub(camera.position).normalize() : camDir;
      const sp = pulled ? spread * 0.5 : spread;
      const dir = aimDir
        .clone()
        .add(new THREE.Vector3((Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp))
        .normalize();
      // What's under the crosshair? Nearest other player along the camera ray.
      const camPos = camera.position;
      // Arena trial drones (local practice targets).
      arenaShot(camPos, dir, SHOT_RANGE);
      const camDist = camPos.distanceTo(new THREE.Vector3(st.x, gy + st.y + 1.4, st.z));
      let reach = SHOT_RANGE + camDist;
      (room.state as HubState).players?.forEach((p, id) => {
        if (id === room.sessionId || !p.alive) return;
        const hit = rayVsPlayer(camPos, dir, { x: p.x, y: groundHeight(p.x, p.z) + p.y, z: p.z }, p.mode === "rover" ? 1.7 : 0.55, p.mode === "rover" ? 2.2 : 1.95);
        if (hit && hit.t > camDist && hit.t < reach) reach = hit.t;
      });
      const target = camPos.clone().addScaledVector(dir, reach);
      const right = new THREE.Vector3(-Math.cos(st.yaw), 0, Math.sin(st.yaw)).multiplyScalar(0.2);
      const muzzle = new THREE.Vector3(st.x, gy + st.y + (st.crouch ? 1.05 : 1.42), st.z)
        .add(right)
        .add(new THREE.Vector3(Math.sin(st.yaw), 0, Math.cos(st.yaw)).multiplyScalar(0.85));
      const shotDir = target.clone().sub(muzzle).normalize();
      room.send("shoot", { o: { x: muzzle.x, y: muzzle.y, z: muzzle.z }, d: { x: shotDir.x, y: shotDir.y, z: shotDir.z } });
      // Buildings stop bullets (the server applies the same check).
      const free = Math.min(muzzle.distanceTo(target), SHOT_RANGE);
      const wall = Math.min(shotBlockedAt(muzzle, shotDir, colliders, free), terrainBlockedAt(muzzle, shotDir, free));
      const end = muzzle.clone().addScaledVector(shotDir, wall);
      fx.emit({ kind: "flash", at: muzzle });
      sfx.shot();
      fx.emit({ kind: "tracer", from: muzzle, to: end, color: look.glow });
      if (wall < free - 0.01) fx.emit({ kind: "impact", at: end, from: muzzle });
      // Recoil: kick up and a little sideways, climbing through a burst (gun-feel.ts).
      const kick = gunFeel.fire(aiming, st.crouch);
      st.pitch = Math.min(1.2, st.pitch + kick.pitch);
      st.yaw += kick.yaw;
    }
  }

  // The muzzle settles back after a burst.
  st.pitch -= gunFeel.settle(dt);

  // Animation inputs.
  const p = poseIn;
  p.speed = speedNow;
  p.forward = forwardNow;
  p.strafe = strafeNow;
  p.reloading = reloading && armed;
  p.y = st.y;
  p.crouch = st.crouch && !rover;
  p.armed = armed;
  p.pitch = st.pitch;
  p.seated = rover;
  p.dead = !alive;
  p.sinceShot += dt;

  // Report to the server at a fixed rate when something changed.
  const ls = st.lastSent;
  const changed =
    Math.hypot(st.x - ls.x, st.z - ls.z) > 0.01 ||
    Math.abs(st.heading - ls.ry) > 0.01 ||
    Math.abs(st.y - ls.y) > 0.02 ||
    Math.abs(st.pitch - ls.pitch) > 0.02 ||
    st.crouch !== ls.crouch;
  if (alive && changed && now - ls.at >= SEND_EVERY_MS) {
    room.send("move", { x: st.x, z: st.z, y: st.y, ry: st.heading, pitch: st.pitch, crouch: st.crouch && !rover });
    st.lastSent = { at: now, x: st.x, z: st.z, ry: st.heading, y: st.y, pitch: st.pitch, crouch: st.crouch };
  }

  // Over-the-shoulder camera (pulled in for aim-down-sights).
  const eye = rover ? 3.2 : st.crouch ? 1.25 : 1.65;
  const back = rover ? 10 : aiming ? 1.7 : 3.4;
  const shoulder = rover ? 0 : aiming ? 0.55 : 0.75;
  const pitch = rover ? Math.min(st.pitch, 0.3) - 0.15 : st.pitch;
  const f = new THREE.Vector3(Math.sin(st.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(st.yaw) * Math.cos(pitch));
  const rightV = new THREE.Vector3(-Math.cos(st.yaw), 0, Math.sin(st.yaw));
  const pivot = new THREE.Vector3(st.x, gy + st.y + eye, st.z);
  const view: CamView = rover ? "third" : st.view;
  const desired = pivot.clone().addScaledVector(f, -back).addScaledVector(rightV, shoulder);
  let lookAt = pivot.clone().addScaledVector(f, 30).addScaledVector(rightV, shoulder);
  if (view === "first") {
    // At the eyes, a touch forward so the head never fills the view.
    desired.copy(pivot).addScaledVector(new THREE.Vector3(Math.sin(st.yaw), 0, Math.cos(st.yaw)), 0.18);
    lookAt = desired.clone().addScaledVector(f, 30);
  } else if (view === "face") {
    // In front of you, orbiting with the mouse, looking at your face.
    const a = st.heading + st.orbit;
    const dist = 2.9;
    const face = new THREE.Vector3(st.x, gy + st.y + (st.crouch ? 1.1 : 1.55), st.z);
    desired.set(
      face.x + Math.sin(a) * Math.cos(st.orbitPitch) * dist,
      face.y + Math.sin(st.orbitPitch) * dist,
      face.z + Math.cos(a) * Math.cos(st.orbitPitch) * dist,
    );
    lookAt = face;
  }
  desired.y = Math.max(groundHeight(desired.x, desired.z) + 0.5, desired.y);
  if (view !== "first") keepCameraInRoom(pivot, desired, gy);
  if (!st.camInit || view === "first") {
    camera.position.copy(desired);
    st.camInit = true;
  } else {
    camera.position.lerp(desired, 1 - Math.exp(-18 * dt));
  }
  camera.lookAt(lookAt);
  gunFeel.shake(camera, dt);
  // First person: hide your own body (the held rifle shows instead).
  if (c.body) c.body.visible = view !== "first" && !rover;
  if (c.viewRifle) placeViewRifle(c.viewRifle, camera, view === "first" && armed, aiming, poseIn.sinceShot);
  // Dev QA only: window.__awCam = [x, y, z, lookX, lookY, lookZ] pins the camera
  // anywhere, for screenshots of distant districts (scripts/astroworld-snapshot.mjs).
  const pin = QA_HOOKS ? (globalThis as { __awCam?: number[] }).__awCam : undefined;
  if (pin) {
    camera.position.set(pin[0], pin[1], pin[2]);
    camera.lookAt(pin[3], pin[4], pin[5]);
  }
  const pc = camera as THREE.PerspectiveCamera;
  st.fov += ((aiming ? 48 : rover ? 72 : 70) - st.fov) * (1 - Math.exp(-12 * dt));
  if (Math.abs(pc.fov - st.fov) > 0.01) {
    pc.fov = st.fov;
    pc.updateProjectionMatrix();
  }

  // Tell the HUD only when something it shows changed.
  const locked = document.pointerLockElement === el;
  const zone = zoneAt(st.x, st.z);
  const h = st.hud;
  const crouch = st.crouch && !rover;
  if (h.view !== view || h.ammo !== st.ammo || h.reloading !== reloading || h.aiming !== aiming || h.armed !== armed || h.locked !== locked || h.zone !== zone || h.crouch !== crouch) {
    st.hud = { view, ammo: st.ammo, reloading, aiming, armed, locked, zone, crouch };
    onHud(st.hud);
  }
  }

function LocalPlayer({
  room,
  me,
  look,
  mode,
  bubble,
  colliders,
  getTouch,
  onHud,
  onToggleRover,
  respawnSeq,
  getRespawn,
}: {
  room: Room;
  me: NetPlayer;
  look: CharacterLook;
  mode: HubMode;
  bubble?: string;
  colliders: Cover[];
  getTouch: () => TouchInput;
  onHud: (h: LocalHud) => void;
  onToggleRover: () => void;
  respawnSeq: number;
  getRespawn: () => HubRespawnMessage | null;
}) {
  const group = useRef<THREE.Group>(null);
  const { camera, gl } = useThree();
  const pose = useRef<PoseInput>(idlePose());
  const body = useRef<THREE.Group>(null);
  const viewRifle = useRef<THREE.Group>(null);
  const s = useRef<LocalState>({
    fov: 70,
    x: me.x,
    z: me.z,
    y: 0,
    vy: 0,
    yaw: me.ry,
    pitch: 0,
    heading: me.ry,
    crouch: false,
    ammo: MAG_SIZE,
    reloadUntil: 0,
    lastShot: 0,
    firing: false,
    aiming: false,
    camInit: false,
    stepDist: 0,
    view: "third",
    orbit: 0,
    orbitPitch: 0.1,
    lastSent: { at: 0, x: me.x, z: me.z, ry: me.ry, y: 0, pitch: 0, crouch: false },
    hud: { view: "third", ammo: -1, reloading: false, aiming: false, armed: false, locked: false, zone: "", crouch: false },
  });
  const keys = useRef(new Set<string>());

  // Snap to the server's respawn point.
  useEffect(() => {
    const spot = getRespawn();
    if (!spot) return;
    const st = s.current;
    st.x = spot.x;
    st.z = spot.z;
    st.y = 0;
    st.vy = 0;
    st.yaw = st.heading = spot.ry;
    st.pitch = 0;
    st.ammo = MAG_SIZE;
    st.lastSent = { ...st.lastSent, at: performance.now(), x: spot.x, z: spot.z };
  }, [respawnSeq, getRespawn]);

  // Keyboard, mouse and pointer lock.
  useEffect(() => {
    const el = gl.domElement;
    // Dev QA only: lets scripts/astroworld-snapshot.mjs fly to a district without walking to a starport.
    if (QA_HOOKS) Object.assign(window, { __awRoom: room });
    const typing = () => {
      const a = document.activeElement;
      return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement;
    };
    const down = (e: KeyboardEvent) => {
      if (typing()) return;
      startAudio();
      const k = e.key.toLowerCase();
      if (k === "n" && !e.repeat) setMuted(!audioStore.get());
      if (e.repeat && (k === "c" || k === "control" || k === "f")) return;
      keys.current.add(k);
      if (k === "c" || k === "control") s.current.crouch = !s.current.crouch;
      if (k === "r" && s.current.ammo < MAG_SIZE && performance.now() > s.current.reloadUntil) {
        s.current.reloadUntil = performance.now() + RELOAD_MS;
        room.send("reload");
        sfx.reload();
      }
      if (k === "f") onToggleRover();
      if (k === "e" && !e.repeat) toggleTalk();
      if (k === "v" && !e.repeat) {
        s.current.view = NEXT_VIEW[s.current.view];
        s.current.orbit = 0;
        s.current.orbitPitch = 0.1;
      }
      if ([" ", "arrowup", "arrowdown", "tab"].includes(k)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const blur = () => {
      keys.current.clear();
      s.current.firing = false;
      s.current.aiming = false;
    };
    const move = (e: MouseEvent) => {
      if (document.pointerLockElement !== el) return;
      const st = s.current;
      const sens = LOOK_SENS * (st.aiming ? 0.55 : 1);
      if (st.view === "face") {
        // Face view: the mouse swings the camera around you; you don't turn.
        st.orbit -= e.movementX * sens;
        st.orbitPitch = THREE.MathUtils.clamp(st.orbitPitch + e.movementY * sens, -0.5, 1.1);
        return;
      }
      st.yaw -= e.movementX * sens;
      st.pitch = THREE.MathUtils.clamp(st.pitch - e.movementY * sens, -1.2, 1.2);
    };
    const mdown = (e: MouseEvent) => {
      startAudio();
      if (document.pointerLockElement !== el) {
        // A mouse grabs the view; a finger never does (phones have no pointer lock).
        if (e.target === el && !inputMode.get()) void el.requestPointerLock?.();
        return;
      }
      if (e.button === 0) s.current.firing = true;
      if (e.button === 2) s.current.aiming = true;
    };
    const mup = (e: MouseEvent) => {
      if (e.button === 0) s.current.firing = false;
      if (e.button === 2) s.current.aiming = false;
    };
    const ctx = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    window.addEventListener("mousemove", move);
    window.addEventListener("mousedown", mdown);
    window.addEventListener("mouseup", mup);
    el.addEventListener("contextmenu", ctx);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mousedown", mdown);
      window.removeEventListener("mouseup", mup);
      el.removeEventListener("contextmenu", ctx);
    };
  }, [gl, onToggleRover, room]);

  useFrame((_, rawDt) => {
    stepLocal(
      {
        st: s.current,
        keys: keys.current,
        touch: getTouch(),
        me,
        mode,
        camera,
        el: gl.domElement,
        room,
        colliders,
        group: group.current,
        body: body.current,
        viewRifle: viewRifle.current,
        pose: pose.current,
        look,
        onHud,
      },
      rawDt,
    );
    trackPlayerForNpcs(s.current.x, s.current.z);
    trackRacer(s.current.x, s.current.z, mode === "rover");
  });

  const getPose = useCallback(() => pose.current, []);
  return (
    <>
      {/* first-person rifle: lives in world space, moved to the camera every frame */}
      <group ref={viewRifle} visible={false}>
        <Suspense fallback={null}>
          <group rotation={[0, -Math.PI / 2, 0]}>
            <GearModel id="rifle-standard" length={0.9} />
          </group>
        </Suspense>
      </group>
      <group ref={group}>
        {mode === "rover" && <DrivenRover fallback={<RoverModel color={look.glow} />} />}
        {/* the driver rides inside the rover; hidden in first person */}
        <group ref={body}>
          <CharacterBody look={look} pose={getPose} />
        </group>
        <NameTag name={`${me.name} (you)`} crewTag={me.crewTag} crewColor={me.crewColor} look={look} bubble={bubble} height={mode === "rover" ? 3.3 : 2.45} hp={me.hp} showHp={false} hidden={!bubble} />
      </group>
    </>
  );
}

/**
 * QA hooks (camera pin, scene handles) for scripts/astroworld-snapshot.mjs: on
 * in development, and in a local production build made with
 * NEXT_PUBLIC_AW_QA=1 (frame rates are only real in production builds).
 * Never set on Vercel.
 */
/** Sparks thrown when a shot lands on a player. */
const HIT_SPARK = "#ff6a3d";

const QA_HOOKS = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_AW_QA === "1";
/**
 * Roughly how many files each way in asks for, for its loading bar (loading-bar.tsx). A floor,
 * not a promise: the bar counts the files it really sees and only uses this while it has seen fewer.
 */
const ARENA_FILES = 14;
const WORLD_FILES = 150;

/* ============================== buildings ============================== */

/*
 * Lots closer than quality().lotDetail get every detail (signs, boards,
 * pedestals, hero builds); further than quality().lotHide they're hidden, a
 * faint smudge in the deep fog. 150 / 520 m on high, 90 / 360 m on low.
 */

/**
 * Per-lot level of detail, run a few times a second (outside the component:
 * it mutates three.js objects).
 *
 * The world holds ~4,700 objects and three.js recomputes every one's world
 * matrix each frame, though lots never move. Close lots keep doing that (they
 * have animated parts: ships hovering, pets, embers). Lots further out are
 * frozen and refreshed here instead, a few times a second, which also picks
 * up models that finished loading. Hidden lots cost nothing at all.
 */
function updateLotDetail(
  props: WorldProperty[],
  places: Map<string, Placement>,
  cam: THREE.Vector3,
  groups: Map<string, THREE.Group>,
  current: LotDetail,
  set: (v: LotDetail) => void,
) {
  const simple = new Set<string>();
  const hidden = new Set<string>();
  const built = new Set<string>();
  /** Lots that have come within sight and are not built yet, with how far off they are. */
  const fresh: [string, number][] = [];
  const { lotDetail, lotHide, streaming } = quality();
  for (const p of props) {
    const at = places.get(p.id);
    if (!at) continue;
    const d = Math.hypot(at.x - cam.x, at.z - cam.z);
    // Streamed worlds (Low graphics) only build the lots within sight: see nearby.tsx.
    if (!streaming || current.built.has(p.id)) {
      if (!streaming || inSight(distanceToViewer(at.x, at.z, cam), lotHide, true)) built.add(p.id);
    } else {
      const far = distanceToViewer(at.x, at.z, cam);
      if (inSight(far, lotHide, false)) fresh.push([p.id, far]);
    }
    const g = groups.get(p.id);
    if (d > lotHide) {
      hidden.add(p.id);
      simple.add(p.id);
    } else if (d > lotDetail) simple.add(p.id);
    if (!g) continue;
    g.visible = !hidden.has(p.id);
    if (d <= lotDetail) g.matrixWorldAutoUpdate = true;
    else {
      g.matrixWorldAutoUpdate = false;
      if (g.visible) g.updateMatrixWorld(true);
    }
  }
  // Behind a loading screen every lot within sight is built at once: that is what the screen is
  // for. In plain view (driving up to a district) a whole row arriving together was a third of
  // a second with the picture frozen, so there they are built a couple at a time, nearest first;
  // the rest follow on the next rounds, still far off in the fog.
  if (fresh.length > NEW_LOTS_A_ROUND && !loadingScreenUp()) {
    fresh.sort((a, b) => a[1] - b[1]);
    fresh.length = NEW_LOTS_A_ROUND;
  }
  for (const [id] of fresh) built.add(id);
  const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((id) => b.has(id));
  if (!same(simple, current.simple) || !same(hidden, current.hidden) || !same(built, current.built)) set({ simple, hidden, built });
}

/** Lots built per round (updateLotDetail runs about three times a second) while the player is watching. */
const NEW_LOTS_A_ROUND = 2;

/** Which lots are shown plainly, which are hidden, and (in a streamed world) which exist at all. */
interface LotDetail {
  simple: Set<string>;
  hidden: Set<string>;
  built: Set<string>;
}

function PropertyField({ props, places }: { props: WorldProperty[]; places: Map<string, Placement> }) {
  const camera = useThree((st) => st.camera);
  // E at the front of any lot opens its property panel.
  useEffect(() => registerProperties(props, places), [props, places]);
  // `near` = within sign range now; `seen` = ever been near (its label stays
  // mounted after that and is only hidden, see NameTag).
  const [view, setView] = useState<{ near: Set<string>; seen: Set<string> }>({ near: new Set(), seen: new Set() });
  const near = view.near;
  // Starts past the interval, so the first frame already decides which lots to build.
  const tick = useRef(1);
  // Level of detail by distance: full detail close by, the building alone
  // further out, nothing in the deep fog (see quality.ts).
  const [far, setFar] = useState<LotDetail>({ simple: new Set(), hidden: new Set(), built: new Set() });
  // Low graphics builds a lot only once it is within sight (nearby.tsx); High builds them all.
  const streaming = quality().streaming;
  const lotGroups = useRef(new Map<string, THREE.Group>());
  const accent = useMemo(() => {
    const m = new Map<string, string>(DISTRICTS.map((d) => [d.zone, d.accent]));
    m.set(CORE_ZONE, "#a855f7");
    return m;
  }, []);

  useFrame((_, dt) => {
    tick.current += dt;
    if (tick.current < 0.35) return;
    tick.current = 0;
    // Within range, nearest first, at most MAX_NEAR: a full district in view
    // would otherwise stack a dozen signs on top of each other.
    const inRange: [string, number][] = [];
    for (const p of props) {
      const at = places.get(p.id);
      if (!at) continue;
      const d = Math.hypot(at.x - camera.position.x, at.z - camera.position.z);
      if (d < NEAR_DISTANCE) inRange.push([p.id, d]);
    }
    inRange.sort((a, b) => a[1] - b[1]);
    const next = new Set(inRange.slice(0, MAX_NEAR).map(([id]) => id));
    if (next.size !== near.size || [...next].some((id) => !near.has(id))) {
      setView((v) => ({ near: next, seen: [...next].some((id) => !v.seen.has(id)) ? new Set([...v.seen, ...next]) : v.seen }));
    }
    updateLotDetail(props, places, camera.position, lotGroups.current, far, setFar);
  });

  return (
    <>
      {props.map((p) => {
        const at = places.get(p.id);
        return at && (!streaming || far.built.has(p.id)) ? (
          <group
            key={p.id}
            ref={(g) => {
              if (g) lotGroups.current.set(p.id, g);
              else lotGroups.current.delete(p.id);
            }}
          >
            <Building
              prop={p}
              place={at}
              accent={accent.get(p.zone) ?? "#a855f7"}
              near={near.has(p.id)}
              labelMounted={view.seen.has(p.id)}
              simple={far.simple.has(p.id)}
            />
          </group>
        ) : null;
      })}
    </>
  );
}

/* ============================== networking ============================== */

interface Connection {
  status: Status;
  room: Room | null;
  ids: string[];
  error: string | null;
}

const CONNECTING: Connection = { status: "connecting", room: null, ids: [], error: null };

/**
 * The signed-in player's pass for the game server (handle, level, crew), or
 * nothing: not signed in, passes not set up, or the site is unreachable. The
 * game works either way; without one you are a visitor with no crew.
 */
async function fetchPass(): Promise<string | undefined> {
  try {
    const res = await fetch("/api/astroworld/pass", { cache: "no-store" });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { pass?: string | null };
    return body.pass ?? undefined;
  } catch {
    return undefined;
  }
}

interface Kill extends HubKillBroadcast {
  at: number;
}

function useHubRoom(name: string | undefined, loggedIn: boolean, initialSkin: string, venue: Venue, onArenaFail: (why: string) => void, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [conn, setConn] = useState<Connection>(CONNECTING);
  const [chat, setChat] = useState<HubChatBroadcast[]>([]);
  const [stores] = useState(createHudStores);
  const [respawnSeq, setRespawnSeq] = useState(0);
  const respawn = useRef<HubRespawnMessage | null>(null);
  const skinRef = useRef(initialSkin);
  const autoRetries = useRef(0);
  const autoRejoins = useRef(0);

  const retry = useCallback(() => {
    autoRetries.current = 0;
    autoRejoins.current = 0;
    setConn(CONNECTING);
    setAttempt((a) => a + 1);
  }, []);
  const getRespawn = useCallback(() => respawn.current, []);
  const setJoinSkin = useCallback((skin: string) => {
    skinRef.current = skin;
  }, []);

  useEffect(() => {
    // Still at the front door: nobody is put into the world until they choose.
    if (!enabled) return;
    let cancelled = false;
    let room: Room | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      try {
        // A fresh pass for every join (they last minutes): it is what gives a signed-in player their handle and crew.
        const pass = loggedIn ? await fetchPass() : undefined;
        if (cancelled) return;
        // An Arena match is its own room on the same server; the open world is "hub".
        const joined =
          venue.where === "arena"
            ? await new Client(SERVER_URL).joinOrCreate("arena", { name, skin: skinRef.current, spectate: venue.spectate, pass })
            : await new Client(SERVER_URL).joinOrCreate("hub", { name, skin: skinRef.current, at: venue.back ? "arena" : undefined, pass });
        autoRetries.current = 0;
        if (cancelled) {
          void joined.leave();
          return;
        }
        room = joined;
        // The server times the connection so shots are checked against what this player saw.
        joined.onMessage("ping", (id: number) => joined.send("pong", id));
        const players = new Set<string>();
        const refresh = () => setConn((c) => ({ ...c, ids: [...players] }));

        const cb = Callbacks.get(joined);
        cb.onAdd("players", (_p, id) => {
          players.add(String(id));
          refresh();
        });
        cb.onRemove("players", (_p, id) => {
          players.delete(String(id));
          refresh();
        });
        joined.onMessage("chat", (line: HubChatBroadcast) => setChat((prev) => [...prev.slice(-49), line]));
        joined.onMessage("kill", (k: HubKillBroadcast) => {
          stores.kills.set([...stores.kills.get().slice(-39), { ...k, at: Date.now() }]);
          if (k.killer === joined.sessionId) {
            sfx.kill();
            stores.killAt.set(Date.now());
            hitFeedback.kill(k.headshot, venue.where === "arena");
            const me = playerPosition();
            const sponsor = storyStore.get().sponsor;
            if (sponsor && inArena(me.x, me.z)) adjustRep(sponsor, 2);
          }
          if (k.victim === joined.sessionId) sfx.death();
        });
        // An Arena match ended: its Glory goes on the player's career (the results card shows it).
        joined.onMessage("matchEnd", (end: ArenaMatchEnd) => matchEnded(end, joined.sessionId));
        joined.onMessage("shot", (shot: HubShotBroadcast) => {
          if (shot.from === joined.sessionId) {
            if (shot.hit) {
              stores.hit.set(Date.now());
              fx.emit({ kind: "impact", at: shot.end, color: HIT_SPARK, from: shot.o });
              sfx.hit();
              hitFeedback.hit(landedOnHead(shot.end, (joined.state as Partial<HubState>).players?.get(shot.hit)));
            }
            return;
          }
          // A match can already be firing when you walk in: shots may arrive before the first state does.
          const known = (joined.state as Partial<HubState>).players;
          const shooter = known?.get(shot.from);
          const me = known?.get(joined.sessionId);
          if (me) {
            const dx = shot.o.x - me.x;
            const dz = shot.o.z - me.z;
            const d = Math.hypot(dx, dz) || 1;
            // +1 = to my right (right = (-cos ry, sin ry), as the camera uses).
            const side = (dx * -Math.cos(me.ry) + dz * Math.sin(me.ry)) / d;
            sfx.remoteShot(d, side);
            if (shot.hit === joined.sessionId) {
              sfx.hurt();
              gunFeel.hurt();
              stores.hurt.set({ from: Math.atan2(dx, dz), at: Date.now() });
            }
          }
          fx.emit({ kind: "flash", at: shot.o });
          fx.emit({ kind: "tracer", from: shot.o, to: shot.end, color: characterById(shooter?.skin).glow });
          if (shot.hit) fx.emit({ kind: "impact", at: shot.end, color: HIT_SPARK, from: shot.o });
        });
        joined.onMessage("respawn", (spot: HubRespawnMessage) => {
          respawn.current = spot;
          setRespawnSeq((n) => n + 1);
        });
        joined.onMessage("travel", (t: HubTravelBroadcast) => {
          endTalk();
          sfx.flight();
          stores.travel.set({ to: t.name, at: Date.now() });
          respawn.current = { x: t.x, z: t.z, ry: t.ry };
          setRespawnSeq((n) => n + 1);
        });
        joined.onLeave((code) => {
          if (cancelled) return;
          // Dropped for good (the SDK's own reconnect didn't make it): join again
          // quietly a few times before showing "offline". CONSENTED = left on purpose.
          if (code !== CloseCode.CONSENTED && autoRejoins.current < 5) {
            autoRejoins.current++;
            setConn((c) => ({ ...c, status: "connecting" }));
            retryTimer = setTimeout(() => setAttempt((a) => a + 1), 1000);
            return;
          }
          setConn((c) => ({ ...c, status: "offline", error: "Disconnected from Astroworld." }));
        });

        setConn({ status: "online", room: joined, ids: [...players], error: null });
      } catch (err) {
        if (cancelled) return;
        // Couldn't get into a match: go back to the open world instead of showing "offline".
        if (venue.where === "arena") {
          onArenaFail(err instanceof Error ? err.message : String(err));
          return;
        }
        // A slow first load or a network blip shouldn't kick anyone out:
        // retry quietly a couple of times before showing "offline".
        if (autoRetries.current < 2) {
          autoRetries.current++;
          retryTimer = setTimeout(() => setAttempt((a) => a + 1), 1500);
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        setConn({ status: "offline", room: null, ids: [], error: `Can't reach the game server (${msg}).` });
      }
    })();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (room) void room.leave();
    };
  }, [name, loggedIn, attempt, stores, venue, onArenaFail, enabled]);

  return { ...conn, chat, stores, respawnSeq, getRespawn, retry, setJoinSkin };
}

/* ============================== UI pieces ============================== */

const MAP_SIZE = 150;
const MAP_K = MAP_SIZE / 2 / (WORLD_RADIUS + 10);
const mapX = (x: number) => MAP_SIZE / 2 + x * MAP_K;
const mapZ = (z: number) => MAP_SIZE / 2 - z * MAP_K;

/** Districts + building dots: never change, so drawn once (memo), not 10x a second. */
const MinimapBase = memo(function MinimapBase({ places }: { places: Placement[] }) {
  return (
    <g>
      <circle cx={MAP_SIZE / 2} cy={MAP_SIZE / 2} r={SAFE_RADIUS * MAP_K} fill="rgba(16,185,129,0.15)" stroke="#10b981" strokeWidth={1} />
      {DISTRICTS.map((d) => (
        <rect
          key={d.zone}
          x={mapX(d.x - DISTRICT_HALF)}
          y={mapZ(d.z + DISTRICT_HALF)}
          width={DISTRICT_HALF * 2 * MAP_K}
          height={DISTRICT_HALF * 2 * MAP_K}
          fill="rgba(239,68,68,0.12)"
          stroke={d.accent}
          strokeWidth={0.8}
        />
      ))}
      {places.map((p, i) => (
        <rect key={i} x={mapX(p.x) - 1} y={mapZ(p.z) - 1} width={2} height={2} fill="#6b7280" />
      ))}
    </g>
  );
});

function Minimap({ players, meId, places }: { players: { id: string; x: number; z: number; ry: number }[]; meId: string | null; places: Placement[] }) {
  const S = MAP_SIZE;
  const tx = mapX;
  const tz = mapZ;
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="h-24 w-24 rounded-full border-2 border-violet-400/70 bg-[#0a0618]/90 shadow-[0_0_18px_-4px_#b57bff] sm:h-[150px] sm:w-[150px] touchui:h-24! touchui:w-24!">
      <MinimapBase places={places} />
      {players.map((p) =>
        p.id === meId ? (
          <g key={p.id} transform={`translate(${tx(p.x)} ${tz(p.z)}) rotate(${(-p.ry * 180) / Math.PI + 180})`}>
            <path d="M0,-5 L3.5,4 L0,2 L-3.5,4 Z" fill="#fbbf24" />
          </g>
        ) : (
          <circle key={p.id} cx={tx(p.x)} cy={tz(p.z)} r={2.2} fill="#a855f7" />
        ),
      )}
    </svg>
  );
}

function CharacterCard({ c, current, owned, onPick }: { c: CharacterLook; current: boolean; owned: boolean; onPick: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onPick(c.id)}
      className={`gh-card group relative overflow-hidden text-left ${current ? "gh-card-on" : ""}`}
      aria-pressed={current}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={c.image} alt={c.name} loading="lazy" className="aspect-square w-full object-cover" />
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-1.5 pb-1 pt-4 text-[11px] font-semibold text-white">
        {c.name}
        {owned && <span className="ml-1 rounded bg-emerald-500/80 px-1 text-[9px] uppercase">Yours</span>}
      </div>
      <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-[8px] font-bold uppercase tracking-wider" style={{ color: TIER_COLOR[c.tier] }}>
        {TIER_LABEL[c.tier]}
      </span>
    </button>
  );
}

function CharacterPicker({ current, owned, onPick, onClose }: { current: string; owned: Set<string>; onPick: (id: string) => void; onClose: () => void }) {
  const tiers: CharacterLook["tier"][] = ["one_of_one", "rare", "common"];
  const mine = CHARACTERS.filter((c) => owned.has(c.id));
  const grid = (list: CharacterLook[]) => (
    <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6">
      {list.map((c) => (
        <CharacterCard key={c.id} c={c} current={c.id === current} owned={owned.has(c.id)} onPick={onPick} />
      ))}
    </div>
  );
  return (
    <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/70 p-3" onClick={onClose}>
      <div className="gh-panel gh-panel-solid max-h-full w-full max-w-4xl overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div>
            <div className="gh-title text-xl sm:text-2xl">Choose your chimp</div>
            <div className="text-xs text-white/60">Beta: every design is free to wear. Later, only the NFTs you hold.</div>
          </div>
          <button type="button" onClick={onClose} className="gh-btn" aria-label="Close">
            <X className="h-4 w-4" aria-hidden="true" /> Close
          </button>
        </div>
        {mine.length > 0 && (
          <>
            <div className="gh-label mt-4 text-emerald-300">Your chimps</div>
            {grid(mine)}
          </>
        )}
        {tiers.map((tier) => (
          <div key={tier}>
            <div className="gh-label mt-4" style={{ color: TIER_COLOR[tier] }}>
              {TIER_LABEL[tier]} · {CHARACTERS.filter((c) => c.tier === tier).length}
            </div>
            {grid(CHARACTERS.filter((c) => c.tier === tier))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The 3D world. Memoized and fed only stable props, so the HUD (which ticks
 * many times a second: minimap, health, ammo, kill feed) never makes React
 * re-process the whole scene - that re-processing was most of the frame cost.
 */
interface World3DProps {
  room: Room | null;
  ids: string[];
  look: CharacterLook;
  mode: HubMode;
  bubbles: Map<string, string>;
  colliders: Cover[];
  props: WorldProperty[];
  places: Map<string, Placement>;
  models: ModelIndex;
  news: NewsIndex | null;
  getTouch: () => TouchInput;
  onHud: (h: LocalHud) => void;
  onToggleRover: () => void;
  respawnSeq: number;
  getRespawn: () => HubRespawnMessage | null;
  /** In an Arena match room: draw the cover, and the spectator camera for anyone without a fighter's place. */
  arenaMatch: boolean;
  /** The front door is up: nobody is in the world yet, the camera circles the Core. */
  door: boolean;
  /**
   * Build only the Arena, on bare ground under the sky: no city, ships, shops or walkers.
   * For a match (and the start screen): always on phones and Low graphics, where the whole
   * world is more than the device can hold in memory (see `arenaOnly` in quality.ts), and on
   * High until the player first walks out into the world (see HubScene).
   */
  arenaOnly: boolean;
  /** The device took the graphics away (usually out of memory): nothing more will be drawn. */
  /** The device took the graphics away; `background` = while the player was not looking at the page. */
  onGraphicsLost: (background: boolean) => void;
  /** ...and gave them back. */
  onGraphicsBack: () => void;
}

/**
 * Below this, High is not worth it: a shooter at 30-odd frames feels laggy,
 * and the same machine holds 60 on Low. (It used to be 24: an Intel Iris Xe
 * laptop on battery sat at 28-35 on High for good and never stepped down.)
 */
const GUARD_FPS = 40;
/**
 * Auto quality's safety net: if the frame rate stays under GUARD_FPS on high
 * for three 4-second windows in a row (after the first 15 s, while models are
 * still loading), drop to low. Only in Auto: a player who picked High keeps it.
 */
const GUARD = { t: 0, frames: 0, slow: 0, since: 0 };
function guardFrame(dt: number) {
  GUARD.since += dt;
  if (GUARD.since < 15) return;
  GUARD.t += dt;
  GUARD.frames++;
  if (GUARD.t < 4) return;
  const fps = GUARD.frames / GUARD.t;
  GUARD.t = 0;
  GUARD.frames = 0;
  GUARD.slow = fps < GUARD_FPS ? GUARD.slow + 1 : 0;
  if (GUARD.slow >= 3 && autoDropToLow()) GUARD.slow = 0;
}

function FrameGuard() {
  useFrame((_, dt) => guardFrame(Math.min(dt, 0.5)));
  return null;
}

/** One line of the phone menu (☰): big enough for a thumb. */
const MENU_ROW = "flex w-full items-center gap-2 px-3 py-2.5 landscape:py-2 text-left text-sm font-semibold text-white active:bg-white/15";
const VIEW_LABEL: Record<CamView, string> = { third: "Over the shoulder", first: "First person", face: "Face" };

/** HUD button: Auto → High → Low graphics. */
function QualityButton({ row = false }: { row?: boolean }) {
  const s = useSyncExternalStore(qualityStore.subscribe, qualityStore.get, qualityStore.getServer);
  const label = s.choice === "auto" ? `Auto (${s.settings.tier === "high" ? "High" : "Low"})` : s.choice === "high" ? "High" : "Low";
  const why =
    s.choice !== "auto"
      ? ""
      : s.autoDropped
        ? " - lowered because the frame rate was poor"
        : s.autoReason
          ? ` - low for this device (${s.autoReason})`
          : "";
  if (row) {
    return (
      <button type="button" onClick={() => setQualityChoice(nextChoice(s.choice))} className={MENU_ROW}>
        <Settings className="h-4 w-6" aria-hidden="true" />
        <span className="flex-1">Graphics</span>
        <span className="text-xs text-white/60">{label}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setQualityChoice(nextChoice(s.choice))}
      className="gh-btn"
      aria-label={`Graphics: ${label}`}
      title={`Graphics: ${label}${why}. Click to change.`}
    >
      <Settings className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

const World3D = memo(function World3D({
  room,
  ids,
  look,
  mode,
  bubbles,
  colliders,
  props,
  places,
  models,
  news,
  getTouch,
  onHud,
  onToggleRover,
  respawnSeq,
  getRespawn,
  arenaMatch,
  door,
  arenaOnly,
  onGraphicsLost,
  onGraphicsBack,
}: World3DProps) {
  // Closing the game releases the graphics on purpose: the 3D library does it half a second
  // after the canvas has gone. That is not the device taking them away. It was being reported
  // as that for every player who left by the game's own link.
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
    return () => {
      closing.current = true;
      setGraphicsStats(null);
    };
  }, []);
  const state = room?.state as HubState | undefined;
  const q = useSyncExternalStore(qualityStore.subscribe, qualityStore.get, qualityStore.getServer).settings;
  // Antialiasing can only be chosen when the canvas is made: it follows the
  // quality at load time (a High/Low switch applies it on the next visit).
  // Not when the glow will run: the world is then drawn into the glow's own
  // buffer and only copied to the canvas, so an antialiased canvas smooths
  // nothing and still costs every frame - and costs most after Auto steps
  // down to Low mid-visit, when the world IS drawn straight to it (measured
  // on Iris Xe: Low at 33-36 fps that way, against 52-60 without).
  const [antialias] = useState(() => quality().antialias && !bloomAllowed());
  return (
    <Canvas
      // isolate: drei <Html> labels use huge z-indexes; this keeps them all
      // below the HUD, map and menus, which are siblings of the canvas.
      className="!absolute inset-0 isolate z-0"
      camera={{ fov: 70, near: 0.1, far: 3200, position: [0, 20, 40] }}
      dpr={q.dpr}
      gl={{ toneMappingExposure: 1.15, antialias, powerPreference: "high-performance" }}
      onCreated={({ gl, scene }) => {
        // Checking every shader for errors forces the browser to finish each
        // compile on the spot (seconds of stutter while the world loads).
        gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
        // Dev-only hooks for scripts/astroworld-snapshot.mjs (draw-call stats, perf experiments).
        if (QA_HOOKS) Object.assign(window, { __awGl: gl, __awScene: scene, __awLoad: loadCount });
        // What the scene holds, for the visit's own note and any report it sends (load-report.ts).
        setGraphicsStats(() => ({ geo: gl.info.memory.geometries, tex: gl.info.memory.textures, prog: gl.info.programs?.length ?? 0, calls: gl.info.render.calls, tris: gl.info.render.triangles }));
        // A phone short of memory takes the graphics away before it closes the page.
        // Say so (HubScene shows a way back in) instead of leaving a frozen picture.
        // A phone also takes them from a page nobody is looking at; that says nothing about memory.
        gl.domElement.addEventListener("webglcontextlost", (e) => {
          // Leaving the game for another page of the site takes this canvas off the page, and the
          // 3D library then hands the graphics back on purpose. Nothing went wrong: say nothing.
          if (closing.current || !gl.domElement.isConnected) return;
          // Lets the browser hand them back when it can ("webglcontextrestored").
          e.preventDefault();
          const background = document.hidden;
          noteProblem("graphics-lost", background ? "webglcontextlost in the background" : "webglcontextlost");
          onGraphicsLost(background);
        });
        gl.domElement.addEventListener("webglcontextrestored", () => {
          if (!closing.current) onGraphicsBack();
        });
      }}
    >
      <color attach="background" args={["#120c2a"]} />
      <fog key={q.tier} attach="fog" args={["#3a2760", q.fog[0], q.fog[1]]} />
      <FrameGuard />
      {door && <DoorCam arena={arenaOnly} />}
      {/* new models wait hidden until their shaders compile, instead of freezing the page */}
      <ShaderGate />
      {/* only the lamps nearest the camera are really lit; the number of lights never changes */}
      <LightBudget />
      {/* things that never move stop having their position maths redone every frame */}
      <StaticMatrices />
      <WorldLighting reflections={q.reflections} />
      {/*
        Last safety net: every model already has its own fallback, but if anything
        in the 3D world still throws, only the world is lost and the HUD, chat and
        menus keep working, instead of the whole page showing "This page couldn't load".
      */}
      <ModelErrorBoundary fallback={null} what="3D world">
      <ModelIndexContext.Provider value={models}>
      {arenaOnly ? (
        <WorldBackdrop />
      ) : (
        <>
          <WorldScenery showroomRover={SHOWROOM_ROVER} showroomLot={SHOWROOM_LOT} />
          <PropertyField props={props} places={places} />
          <Npcs props={props} places={places} />
          {news && NEWS_SPOTS.map((spot) => <NewsKiosk key={spot.key} news={news} spot={spot} />)}
          <SkyTraffic />
        </>
      )}
      <Arena />
      {arenaMatch && <ArenaMatchCover />}
      {/* state.players is undefined until the first sync from the server */}
      {arenaMatch && room && state?.players && !state.players.get(room.sessionId) && <SpectatorCam room={room} />}
      {!arenaOnly && (
        <>
          <GrandPrix />
          <ObjectiveTracker getMe={playerPosition} />
          <Astroburger />
          <Starports />
          <Roadside />
          <WildLandmarks />
        </>
      )}
      <Effects />
      {/* Halos on neon/lamps that opt in by going brighter than white (desktop only). */}
      <GameBloom />

      {room &&
        state &&
        ids.map((id) => {
          const p = state.players.get(id);
          if (!p) return null;
          if (id === room.sessionId) {
            return (
              <LocalPlayer
                key={id}
                room={room}
                me={p}
                look={look}
                mode={mode}
                bubble={bubbles.get(id)}
                colliders={colliders}
                getTouch={getTouch}
                onHud={onHud}
                onToggleRover={onToggleRover}
                respawnSeq={respawnSeq}
                getRespawn={getRespawn}
              />
            );
          }
          return <RemoteChimp key={id} player={p} bubble={bubbles.get(id)} />;
        })}
      </ModelIndexContext.Provider>
      </ModelErrorBoundary>
    </Canvas>
  );
});

/* ============================== live HUD ============================== */

/** Minimal external store: the HUD subscribes, the 3D world and network write. */
interface Store<T> {
  get: () => T;
  set: (v: T) => void;
  subscribe: (cb: () => void) => () => void;
}
function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (v: T) => {
      value = v;
      subs.forEach((cb) => cb());
    },
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
}
function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

interface HudStores {
  hud: Store<LocalHud>;
  kills: Store<Kill[]>;
  /** Last flight: where to and when (drives the flight cut-scene). */
  travel: Store<{ to: string; at: number }>;
  /** Last time I was hit, and the world direction the shot came from (atan2(dx, dz) from me). */
  hurt: Store<{ from: number; at: number }>;
  /** Last time I got a kill (kill hit marker). */
  killAt: Store<number>;
  hit: Store<number>;
}
function createHudStores(): HudStores {
  return {
    hud: createStore<LocalHud>({ view: "third", ammo: MAG_SIZE, reloading: false, aiming: false, armed: false, locked: false, zone: CORE_ZONE, crouch: false }),
    kills: createStore<Kill[]>([]),
    travel: createStore({ to: "", at: 0 }),
    hurt: createStore({ from: 0, at: 0 }),
    killAt: createStore(0),
    hit: createStore(0),
  };
}

/**
 * Everything on screen that changes many times a second (crosshair, health,
 * ammo, minimap, kill feed, scoreboard, death screen). It owns its own clock
 * and server-state polling, so none of that re-renders the page or the world.
 */
function LiveHud({
  room,
  status,
  online,
  propertyCount,
  placeList,
  look,
  mode,
  touch,
  picking,
  scores,
  stores,
  onToggleRover,
  onOpenPicker,
  onFeedback,
  onChat,
  onToggleScores,
  onNextView,
  fullscreen,
  news,
  props,
  places,
  arena,
}: {
  room: Room | null;
  status: Status;
  online: number;
  propertyCount: number;
  placeList: Placement[];
  look: CharacterLook;
  mode: HubMode;
  touch: boolean;
  picking: boolean;
  scores: boolean;
  stores: HudStores;
  onToggleRover: () => void;
  onOpenPicker: () => void;
  onFeedback: () => void;
  onChat: () => void;
  onToggleScores: () => void;
  onNextView: () => void;
  fullscreen: { can: boolean; on: boolean; toggle: () => void };
  news: NewsIndex | null;
  props: WorldProperty[];
  places: Map<string, Placement>;
  /** In an Arena match room: the fight is all that is on screen. */
  arena: boolean;
}) {
  const hud = useStore(stores.hud);
  // Phones: everything that isn't needed every second lives behind one ☰ button.
  const [menuOpen, setMenuOpen] = useState(false);
  const topBtn = touch ? "flex h-10 min-w-10 items-center justify-center text-base" : "";
  const kills = useStore(stores.kills);
  const hitAt = useStore(stores.hit);
  // World map (M).
  const [mapOpen, setMapOpen] = useState(false);
  const closeMap = useCallback(() => setMapOpen(false), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return;
      if ((e.key === "m" || e.key === "M") && !e.repeat) setMapOpen((o) => !o);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const travel = useStore(stores.travel);
  const hurt = useStore(stores.hurt);
  const killAt = useStore(stores.killAt);
  const muted = useSyncExternalStore(audioStore.subscribe, audioStore.get, audioStore.get);
  const [now, setNow] = useState(() => Date.now());
  const [snap, setSnap] = useState<Snap>({ players: [], hp: MAX_HP, alive: true, results: false });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  // A flight lands somewhere else at once. Its cut-scene covers that for 2.1 s (then fades), and
  // where the world is built as the player reaches it (Low graphics), until the landing place has
  // settled: 9 s at most. The quiet spell is longer than a curtain's because the first of the new
  // place's files is only asked for a few tenths of a second after landing.
  const flying = travel.at > 0 && now - travel.at < 9000;
  const landed = useSceneSettled(flying, travel.at, 900, 8500);
  const flightUp = flying && (now - travel.at < 2100 || !landed);
  useLayoutEffect(() => {
    setLoadingScreen("flight", flightUp);
    return () => setLoadingScreen("flight", false);
  }, [flightUp]);

  // Server-state snapshot for the HUD, 10x a second.
  useEffect(() => {
    const state = room?.state as HubState | undefined;
    if (!room || !state) return;
    const t = setInterval(() => {
      const players: Snap["players"] = [];
      state.players?.forEach((p, id) => players.push({ id, name: p.name, crewTag: p.crewTag, crewColor: p.crewColor, bot: p.bot, alive: p.alive, x: p.x, z: p.z, ry: p.ry, kills: p.kills, deaths: p.deaths }));
      const me = state.players?.get(room.sessionId);
      setSnap({ players, hp: me?.hp ?? MAX_HP, alive: me?.alive ?? true, results: (state as { phase?: string }).phase === "results" });
    }, 100);
    return () => clearInterval(t);
  }, [room]);

  // A phone has less room: the last three there, five on a monitor.
  const recentKills = kills.filter((k) => now - k.at < 6000).slice(touch ? -3 : -5);
  const killer = !snap.alive ? [...kills].reverse().find((k) => room && k.victim === room.sessionId) : undefined;
  // Damage direction: screen angle (clockwise from straight ahead) of whoever just hit me.
  const meSnap = room ? snap.players.find((p) => p.id === room.sessionId) : undefined;
  const hurtAge = now - hurt.at;
  const hurtAngle = meSnap ? meSnap.ry - hurt.from : 0;
  const safe = hud.zone === CORE_ZONE;
  const myStats = snap.players.find((p) => room && p.id === room.sessionId);
  const talking = useSyncExternalStore(npcTalkStore.subscribe, () => npcTalkStore.get().talking !== null, () => false);
  const npcContext: NpcContext = {
    players: snap.players,
    online,
    propertyCount,
    magSize: MAG_SIZE,
    travel: (to: string) => room?.send("travel", { to }),
  };

  return (
    <>
    {/* crosshair */}
    {room && mode === "walk" && snap.alive && hud.view === "face" && (
      <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center">
        <div className="gh-panel !rounded-full px-3 py-1 text-xs">
          {touch ? (
            <>Face view · drag to look · ☰ Camera to switch</>
          ) : (
            <>
              Face view · move the mouse to look around you · <b>V</b> to switch view
            </>
          )}
        </div>
      </div>
    )}
    {room && mode === "walk" && snap.alive && hud.view !== "face" && (
      <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        {hud.armed ? (
          <div className="relative" style={{ width: hud.aiming ? 18 : 34, height: hud.aiming ? 18 : 34, transition: "all 120ms" }}>
            <span className="absolute left-1/2 top-0 h-2 w-0.5 -translate-x-1/2 bg-white/90" />
            <span className="absolute bottom-0 left-1/2 h-2 w-0.5 -translate-x-1/2 bg-white/90" />
            <span className="absolute left-0 top-1/2 h-0.5 w-2 -translate-y-1/2 bg-white/90" />
            <span className="absolute right-0 top-1/2 h-0.5 w-2 -translate-y-1/2 bg-white/90" />
            <span className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
          </div>
        ) : (
          <span className="block h-1.5 w-1.5 rounded-full bg-white/70" />
        )}
      </div>
    )}
    {/* my shot landed: hit and kill markers, the skull that floats off, the corners lighting up on a kill */}
    {room && mode === "walk" && snap.alive && hud.view !== "face" && <HitFeedback hitAt={hitAt} killAt={killAt} now={now} />}

    {/* status + minimap */}
    <div className="pointer-events-none absolute left-2 top-2 z-20 flex flex-col gap-2 sm:left-3 sm:top-3">
      <div className="gh-panel max-w-[46vw] px-2 py-1.5 text-[11px] sm:max-w-none sm:px-3 sm:py-2 sm:text-xs">
        <div className={`gh-label ${arena ? "text-amber-300" : safe ? "text-emerald-300" : "text-red-400"}`}>
          {arena ? "The Arena · Free-for-all" : `${hud.zone} · ${safe ? "Safe zone" : "Combat zone"}`}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-white/80">
          <span className={`inline-block h-2 w-2 rounded-full ${status === "online" ? "bg-emerald-400" : status === "connecting" ? "bg-amber-400" : "bg-red-500"}`} />
          {status === "online"
            ? arena
              ? `${online} in the ring`
              : `${online} chimp${online === 1 ? "" : "s"} online${touch ? "" : ` · ${propertyCount} properties`}`
            : status === "connecting"
              ? "Connecting…"
              : "Offline"}
        </div>
        <div className="mt-0.5 hidden text-[10px] text-white/50 sm:block touchui:hidden!">Beta · free to play</div>
      </div>
      {room && (arena ? <ArenaRadar players={snap.players} meId={room.sessionId} /> : <Minimap players={snap.players} meId={room.sessionId} places={placeList} />)}
    </div>

    {/* character + rover buttons, kill feed */}
    <div className={`absolute right-2 top-2 flex flex-col items-end gap-2 sm:right-3 sm:top-3 ${menuOpen ? "z-[35]" : "z-20"}`}>
      <div className="flex gap-1.5 sm:gap-2">
        {!touch && (
          <button
            type="button"
            onClick={onOpenPicker}
            className="gh-btn !justify-start !p-1 !text-left !normal-case !tracking-normal sm:!pr-3"
            aria-label={`Character: ${look.name}. Change`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={look.face} alt="" className="h-8 w-8 rounded-md object-cover" />
            <span className="hidden leading-tight sm:block">
              {look.name}
              <span className="block text-[9px] uppercase tracking-wider" style={{ color: TIER_COLOR[look.tier] }}>
                {TIER_LABEL[look.tier]} · change
              </span>
            </span>
          </button>
        )}
        {!arena && (
          <>
            <button
              type="button"
              onClick={onToggleRover}
              disabled={!room}
              className={`gh-btn gh-gold ${topBtn}`}
              aria-label={mode === "walk" ? "Rover" : "Walk"}
            >
              {mode === "walk" ? <Car className="h-4 w-4" aria-hidden="true" /> : <Footprints className="h-4 w-4" aria-hidden="true" />}
              {!touch && <span className="hidden sm:inline">{mode === "walk" ? "Rover (F)" : "Walk (F)"}</span>}
            </button>
            <button
              type="button"
              onClick={() => setMapOpen(true)}
              disabled={!room}
              className={`gh-btn ${topBtn}`}
              aria-label="Map"
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              {!touch && <span className="hidden sm:inline">Map (M)</span>}
            </button>
          </>
        )}
        {touch ? (
          <>
            <button type="button" onClick={onChat} disabled={!room} className={`gh-btn ${topBtn}`} aria-label="Chat">
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className={`gh-btn ${menuOpen ? "gh-gold" : ""} ${topBtn}`}
              aria-label="Menu"
              aria-expanded={menuOpen}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                startAudio();
                setMuted(!muted);
              }}
              className="gh-btn"
              aria-label={muted ? "Sound off" : "Sound on"}
              title={muted ? "Sound off (N)" : "Sound on (N)"}
            >
              {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
            </button>
            <QualityButton />
            <FeedbackButton onClick={onFeedback} />
            <Link href="/" className="gh-btn" aria-label="Leave Astroworld" title="Leave Astroworld">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span className="hidden lg:inline">Exit</span>
            </Link>
          </>
        )}
      </div>
      {touch && menuOpen && (
        <>
          {/* tap anywhere else to close */}
          <div className="fixed inset-0 -z-10" onPointerDown={() => setMenuOpen(false)} />
          <div className="gh-panel gh-panel-solid max-h-[calc(100dvh-4rem)] w-60 overflow-y-auto overscroll-contain">
            <button
              type="button"
              className={MENU_ROW}
              onClick={() => {
                setMenuOpen(false);
                onOpenPicker();
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={look.face} alt="" className="h-6 w-6 rounded object-cover" />
              <span className="flex-1 truncate">{look.name}</span>
              <span className="text-xs text-white/60">change</span>
            </button>
            <button type="button" className={MENU_ROW} onClick={onNextView}>
              <Camera className="h-4 w-6" aria-hidden="true" />
              <span className="flex-1">Camera</span>
              <span className="text-xs text-white/60">{VIEW_LABEL[hud.view]}</span>
            </button>
            <button
              type="button"
              className={MENU_ROW}
              onClick={() => {
                setMenuOpen(false);
                onToggleScores();
              }}
            >
              <Trophy className="h-4 w-6" aria-hidden="true" />
              <span className="flex-1">Scoreboard</span>
            </button>
            <button
              type="button"
              className={MENU_ROW}
              onClick={() => {
                startAudio();
                setMuted(!muted);
              }}
            >
              {muted ? <VolumeX className="h-4 w-6" aria-hidden="true" /> : <Volume2 className="h-4 w-6" aria-hidden="true" />}
              <span className="flex-1">Sound</span>
              <span className="text-xs text-white/60">{muted ? "off" : "on"}</span>
            </button>
            <QualityButton row />
            {fullscreen.can && (
              <button
                type="button"
                className={MENU_ROW}
                onClick={() => {
                  setMenuOpen(false);
                  fullscreen.toggle();
                }}
              >
                <Maximize className="h-4 w-6" aria-hidden="true" />
                <span className="flex-1">{fullscreen.on ? "Leave full screen" : "Full screen"}</span>
              </button>
            )}
            <button
              type="button"
              className={MENU_ROW}
              onClick={() => {
                setMenuOpen(false);
                onFeedback();
              }}
            >
              <MessageSquareText className="h-4 w-6" aria-hidden="true" />
              <span className="flex-1">Send feedback</span>
            </button>
            <Link href="/" className={`${MENU_ROW} border-t border-white/10 text-white/70`}>
              <ArrowLeft className="h-4 w-6" aria-hidden="true" />
              <span className="flex-1">Leave Astroworld</span>
            </Link>
          </div>
        </>
      )}
      <div className="pointer-events-none flex flex-col items-end gap-1">
        {recentKills.map((k) => (
          <div key={`${k.at}-${k.victim}`} className="gh-panel flex items-center gap-1.5 !rounded-md px-2 py-0.5 text-xs">
            <span className="font-semibold text-amber-300">{k.killerName}</span>
            {k.headshot ? <Crosshair className="h-3.5 w-3.5 text-red-300" aria-label="headshot" /> : <Sparkle className="h-3 w-3 text-white/70" aria-hidden="true" />}
            <span className="font-semibold text-red-300">{k.victimName}</span>
          </div>
        ))}
      </div>
    </div>

    {/* health + ammo */}
    {room && (
      <div className="gh-panel pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2.5 px-2.5 py-1.5 touchui:border-0 touchui:bg-none touchui:p-0 touchui:shadow-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={look.face} alt="" className="h-10 w-10 rounded-md object-cover touchui:hidden" style={{ boxShadow: `0 0 0 1.5px ${look.glow}` }} />
        <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="gh-label max-w-32 truncate touchui:hidden">{look.name}</span>
          <span className="gh-label text-white/60">{myStats ? `${myStats.kills} kills · ${myStats.deaths} deaths` : ""}</span>
        </div>
        <div className="flex w-56 gap-1">
          {Array.from({ length: 5 }, (_, i) => {
            const fill = Math.max(0, Math.min(1, snap.hp / (MAX_HP / 5) - i));
            return (
              <div key={i} className="h-2.5 flex-1 -skew-x-12 overflow-hidden border border-white/25 bg-black/60">
                <div className={`h-full transition-all ${snap.hp > 40 ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]"}`} style={{ width: `${fill * 100}%` }} />
              </div>
            );
          })}
        </div>
        </div>
      </div>
    )}
    {room && hud.armed && (
      <div className={`pointer-events-none absolute text-white ${touch ? "bottom-12 left-1/2 flex -translate-x-1/2 items-baseline gap-2 [&>div:first-child]:text-xl" : "bottom-4 right-4 text-right"}`}>
        <div className="gh-num text-3xl">
          {hud.reloading ? "··" : hud.ammo}
          <span className="text-base text-white/50"> / {MAG_SIZE}</span>
        </div>
        <div className="gh-label" style={{ color: look.glow }}>
          {hud.reloading ? "Reloading…" : hud.ammo === 0 ? (touch ? "Tap Load" : "Press R to reload") : "Astral rifle"}
        </div>
      </div>
    )}

    {/* damage direction: a red arc on the side the shot came from */}
    {room && snap.alive && hurt.at > 0 && hurtAge < 1200 && (
      <svg
        className="pointer-events-none absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2"
        viewBox="-100 -100 200 200"
        style={{ opacity: 1 - hurtAge / 1200, transform: `translate(-50%, -50%) rotate(${(hurtAngle * 180) / Math.PI}deg)` }}
      >
        <path d="M -38 -88 A 96 96 0 0 1 38 -88" fill="none" stroke="#ef4444" strokeWidth={9} strokeLinecap="round" />
      </svg>
    )}

    {/* hurt vignette */}
    {room && snap.hp < MAX_HP && snap.alive && (
      <div className="pointer-events-none absolute inset-0" style={{ boxShadow: `inset 0 0 ${160 - snap.hp}px rgba(220,38,38,${(1 - snap.hp / MAX_HP) * 0.6})` }} />
    )}

    {/* arena trial countdown / results */}
    {room && <TrialHud />}
    {room && <RaceHud />}

    {/* story: objective marker + first-visit briefing + chapter tracker */}
    {room && status === "online" && !arena && <ObjectiveMarker />}
    {room && status === "online" && !picking && !arena && <Story onArrive={stores.travel.subscribe} />}

    {/* you got one */}
    {room && snap.alive && !snap.results && <KillToast kills={kills} meId={room.sessionId} now={now} />}

    {/* full world map */}
    {mapOpen && room && !arena && (
      <WorldMap
        props={props}
        places={places}
        players={snap.players}
        npcs={npcPositions()}
        meId={room.sessionId}
        onClose={closeMap}
        hideout={isDone(storyStore.get(), "ch2-docks") ? HIDEOUT : null}
      />
    )}

    {/* flight cut-scene after boarding a ship */}
    {travel.at > 0 && <FlightOverlay to={travel.to} up={flightUp} />}

    {/* NPCs: talk prompt + conversation */}
    {room && mode === "walk" && snap.alive && !picking && !arena && <NpcHud context={npcContext} touch={touch} news={news} />}

    {/* click-to-play (desktop) */}
    {room && status === "online" && !touch && !hud.locked && !picking && snap.alive && !talking && !isWatching() && !snap.results && <ControlsCard arena={arena} />}

    {/* scoreboard */}
    {scores && (
      <div
        onClick={touch ? onToggleScores : undefined}
        className={`absolute left-1/2 top-16 z-30 max-h-[calc(100%-5rem)] w-80 max-w-[calc(100%-1rem)] -translate-x-1/2 overflow-y-auto gh-panel gh-panel-solid p-3 text-sm ${touch ? "" : "pointer-events-none"}`}
      >
        {touch && <div className="mb-2 text-center text-[10px] uppercase tracking-widest text-white/40">Tap to close</div>}
        <div className="gh-label mb-2 flex justify-between text-white/50">
          <span>Chimp</span>
          <span>K / D</span>
        </div>
        {[...snap.players]
          .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
          .map((p) => (
            <div key={p.id} className={`flex justify-between py-0.5 ${room && p.id === room.sessionId ? "text-amber-300" : ""}`}>
              <span className="truncate">
                <CrewTag tag={p.crewTag} color={p.crewColor} />
                {p.name}
                <BotTag bot={p.bot} />
              </span>
              <span className="tabular-nums">
                {p.kills} / {p.deaths}
              </span>
            </div>
          ))}
      </div>
    )}

    {/* death */}
    {room && !snap.alive && (
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-red-950/40">
        <div className="text-center text-white">
          <div className="gh-title text-4xl tracking-widest text-red-400 drop-shadow-[0_0_14px_rgba(239,68,68,0.7)]">Eliminated</div>
          {killer && (
            <div className="mt-1 text-sm">
              by {killer.killerName}
              {killer.headshot ? " · headshot" : ""}
            </div>
          )}
          <div className="mt-2 text-xs text-white/60">{arena ? "Back in the ring in a moment…" : "Respawning in the Core…"}</div>
        </div>
      </div>
    )}
    </>
  );
}

/** Touch controls, fed the few HUD facts they show (armed, aiming, crouched) without re-rendering the page. */
function TouchLayer({ input, hudStore, rover, onToggleRover }: { input: React.RefObject<TouchInput>; hudStore: Store<LocalHud>; rover: boolean; onToggleRover: () => void }) {
  const hud = useStore(hudStore);
  return <TouchControls inputRef={input} hud={hud} rover={rover} onToggleRover={onToggleRover} />;
}

/* ============================== the page ============================== */

interface Snap {
  players: { id: string; name: string; crewTag?: string; crewColor?: string; bot?: boolean; alive?: boolean; x: number; z: number; ry: number; kills: number; deaths: number }[];
  hp: number;
  alive: boolean;
  /** An Arena match has just ended and its results are on screen. */
  results: boolean;
}

export function HubScene({ playerName, loggedIn }: { playerName?: string; loggedIn: boolean }) {
  const [skin, setSkin] = useState(loadSkin);
  // The open world, or an Arena match room (fighting or watching).
  const [venue, setVenue] = useState<Venue>(OPEN_WORLD);
  const [matchNote, setMatchNote] = useState("");
  const arenaFailed = useCallback((why: string) => {
    setMatchNote(`Couldn't join a match (${why}). You're back in the open world.`);
    setVenue({ where: "hub", spectate: false, back: true });
  }, []);
  // The front door stays up until the player picks Fight or Explore.
  const [door, setDoor] = useState(true);
  const graphics = useSyncExternalStore(qualityStore.subscribe, qualityStore.get, qualityStore.getServer).settings;
  // A match, and the start screen before it, build only the Arena: always on phones and Low
  // graphics, and on High until the player has walked out into the open world this visit. The
  // world is 40 MB of models; "Fight now" should not wait for a city nobody asked to see yet.
  // Once they have been out there it stays built on High, so going between the two is instant.
  const [worldSeen, setWorldSeen] = useState(false);
  if (!door && venue.where !== "arena" && !worldSeen) setWorldSeen(true);
  const arenaOnly = (graphics.arenaOnly || !worldSeen) && (door || venue.where === "arena");
  // "front": taken while the player was playing (a device short of memory). "background": taken
  // while they were away from the page, which phones do to any tab and says nothing about memory.
  const [graphicsLost, setGraphicsLost] = useState<false | "front" | "background">(false);
  const onGraphicsLost = useCallback((background: boolean) => setGraphicsLost(background ? "background" : "front"), []);
  const onGraphicsBack = useCallback(() => setGraphicsLost(false), []);
  // Nobody watches the game assemble itself (scene-ready.ts). Behind the front door the
  // scene stays covered until it is whole; on the way into a match or the world a curtain
  // stays up until the place and the people in it are there. Both then fade.
  const doorReady = useSceneSettled(door, "door", 500, 12_000);
  // Each way in (the door's two buttons, into a match, back out of one) is a trip with its own curtain.
  const [trip, setTrip] = useState(0);
  /** How many of the open world's two lists (properties, news) have answered. */
  const [lists, setLists] = useState(0);
  const { status, room, ids, error, chat, stores, respawnSeq, getRespawn, retry, setJoinSkin } = useHubRoom(playerName, loggedIn, skin, venue, arenaFailed, !door);
  useEffect(() => {
    matchRoom.set(venue);
    return () => matchRoom.set(OPEN_WORLD);
  }, [venue]);
  // How far this visit got, for the device's own account of it (load-report.ts).
  // The game is on the page: at its start screen. When it comes off the page (the player took a
  // link to the rest of the site) the note is closed, so nothing that happens to the tab later
  // is counted as the game failing.
  useEffect(() => {
    markStage("door");
    return leaveGame;
  }, []);
  // Apart from the stage: Auto can step the graphics down mid-match, and that is not a return to the start screen.
  useEffect(() => {
    noteSettings({ tier: graphics.tier, safe: graphics.safe });
  }, [graphics.tier, graphics.safe]);
  useEffect(() => {
    if (status !== "online" || !room) return;
    markStage("joined");
    const t = setTimeout(() => markStage("playing"), 20_000);
    return () => clearTimeout(t);
  }, [status, room]);
  // In the room: the curtain lifts once everyone's models are in and drawn. 9 s at the most for
  // a match (it does not wait for anyone, so a slow connection gets a scene still filling in);
  // the open world is far bigger and nobody is shooting yet, so it may take 20.
  // Joined is not yet "everyone is here": the people in the room are announced a moment later
  // (longer on a slow connection), and only then do their models start to load.
  // The open world has one more "not yet": it is built from two lists, the properties and the
  // news. Until both have answered (with a result or without) there is nothing to build, and a
  // player who chose Explore before they arrived was shown bare ground, then lots dropping in.
  const arrived = useSceneSettled(
    trip > 0 && status === "online" && !!room,
    `${trip}:${room?.roomId ?? ""}`,
    500,
    venue.where === "arena" ? 9_000 : 20_000,
    ids.length === 0 || (venue.where !== "arena" && lists < 2),
  );
  // The match is on screen: tell the room. Until then (12 s at the most) it lets nobody hurt
  // this player, who would otherwise be shot standing still behind the loading screen.
  // Only a room that asks is told (wantsReady): one running older code has no handler for the
  // message, and a room drops whoever sends it something it does not know.
  useEffect(() => {
    if (arrived && room && wantsReady(room)) room.send(ARENA_READY);
  }, [arrived, room]);
  useEffect(() => {
    if (!matchNote) return;
    const t = setTimeout(() => setMatchNote(""), 6000);
    return () => clearTimeout(t);
  }, [matchNote]);
  const goTo = useCallback(
    (next: Venue) => {
      document.exitPointerLock?.();
      setMatchNote("");
      setTrip((t) => t + 1);
      setVenue(next);
      retry(); // drop the old room's players from the screen while the new room connects
    },
    [retry],
  );
  const fightInArena = useCallback(() => goTo({ where: "arena", spectate: false, back: false }), [goTo]);
  const watchArena = useCallback(() => goTo({ where: "arena", spectate: true, back: false }), [goTo]);
  const leaveArena = useCallback(() => goTo({ where: "hub", spectate: false, back: true }), [goTo]);
  // Dev QA only: scripts/astroworld-snapshot.mjs enters and leaves a match without walking to the Arena.
  useEffect(() => {
    if (QA_HOOKS) Object.assign(window, { __awFight: fightInArena, __awWatch: watchArena, __awLeave: leaveArena });
  }, [fightInArena, watchArena, leaveArena]);
  const [draft, setDraft] = useState("");
  const touch = useTouchMode();
  const rootRef = useRef<HTMLDivElement>(null);
  // The game owns the whole window on every device: no page scrolling behind it, screen kept awake.
  usePhoneScreen(true, rootRef);
  const fullscreen = useFullscreen(rootRef);
  const muted = useSyncExternalStore(audioStore.subscribe, audioStore.get, audioStore.get);
  const enter = useCallback(
    (fight: boolean) => {
      startAudio();
      // Phones: take the whole screen while we have the tap (browsers only allow it from one).
      if (touch && fullscreen.can && !fullscreen.on) fullscreen.toggle();
      if (fight) setVenue({ where: "arena", spectate: false, back: false });
      setTrip((t) => t + 1);
      setDoor(false);
      markStage(fight ? "fight" : "explore");
    },
    [touch, fullscreen],
  );
  const enterFight = useCallback(() => enter(true), [enter]);
  const enterWorld = useCallback(() => enter(false), [enter]);
  // Phones held upright: a one-time nudge that sideways shows more of the world.
  const [turnHint, setTurnHint] = useState(() => window.matchMedia("(orientation: portrait)").matches);
  useEffect(() => {
    if (!turnHint) return;
    const t = setTimeout(() => setTurnHint(false), 7000);
    const mq = window.matchMedia("(orientation: portrait)");
    const turned = () => !mq.matches && setTurnHint(false);
    mq.addEventListener("change", turned);
    return () => {
      clearTimeout(t);
      mq.removeEventListener("change", turned);
    };
  }, [turnHint]);
  const [picking, setPicking] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const openFeedback = useCallback(() => setFeedback(true), []);
  const closeFeedback = useCallback(() => setFeedback(false), []);
  const [owned, setOwned] = useState<Set<string>>(new Set());
  const [props, setProps] = useState<WorldProperty[]>([]);
  const [scores, setScores] = useState(false);
  // Phones: the chat box opens from a button (the joystick needs that corner).
  const [chatOpen, setChatOpen] = useState(false);
  const chatInput = useRef<HTMLInputElement>(null);
  const touchInput = useRef<TouchInput>(emptyTouchInput());

  const look = characterById(skin);

  // Mode is remembered per session, so a fresh join always starts on foot.
  const [modeFor, setModeFor] = useState<{ session: string; mode: HubMode } | null>(null);
  const myMode: HubMode = room && modeFor?.session === room.sessionId ? modeFor.mode : "walk";


  // Artist models that have passed scripts/check-models.mjs.
  const [models, setModels] = useState<ModelIndex>({});
  useEffect(() => {
    let live = true;
    void fetchModelIndex().then((m) => {
      if (live) setModels(m);
    });
    return () => {
      live = false;
    };
  }, []);

  // While the player reads the front door: their own chimp and the rifle, so the way in has less to fetch.
  useEffect(() => preloadCharacter(models, skin), [models, skin]);
  useEffect(() => preloadGear(["rifle-standard"]), []);
  // ...and the connections the join will use, held open.
  useEffect(() => (door ? keepServerWarm() : undefined), [door]);

  // Astro-News issue for the kiosk (none published = no kiosk).
  const [news, setNews] = useState<NewsIndex | null>(null);
  useEffect(() => {
    let live = true;
    void fetchNews().then((n) => {
      if (!live) return;
      setNews(n);
      setLists((c) => c + 1);
    });
    return () => {
      live = false;
    };
  }, []);

  // Properties from the market.
  useEffect(() => {
    let live = true;
    fetch("/api/world")
      .then((r) => r.json())
      .then((d: { properties?: WorldProperty[] }) => {
        if (live && d.properties) setProps(d.properties);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setLists((c) => c + 1);
      });
    return () => {
      live = false;
    };
  }, []);

  // The player's Arena career: from their account when signed in, else from this device.
  useEffect(() => {
    void openCareer(loggedIn);
  }, [loggedIn]);

  // Which designs does this wallet actually hold?
  useEffect(() => {
    if (!loggedIn) return;
    let live = true;
    fetch("/api/me/assets", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { nfts?: { name: string }[] }) => {
        if (!live || !d.nfts) return;
        const mine = new Set<string>();
        for (const n of d.nfts) {
          const c = characterForNftName(n.name);
          if (c) mine.add(c.id);
        }
        setOwned(mine);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [loggedIn]);

  const places = useMemo(() => layoutProperties(props), [props]);
  const placeList = useMemo(() => [...places.values()], [places]);
  useEffect(() => placeInteriors(places), [places]);
  // Walking obstacles and bullet cover in one list (heights stop bullets; see shared buildingCover).
  const colliders = useMemo<Cover[]>(
    () => [
      ...STATIC_COLLIDERS,
      [SHOWROOM.x, SHOWROOM.z, 4.6, 0.6],
      // parked rovers beside the showroom (see ShowroomLot)
      [SHOWROOM.x - 7.5, SHOWROOM.z + 2, 2.4, 2.4],
      [SHOWROOM.x + 7.5, SHOWROOM.z + 2, 2.4, 2.4],
      [SHOWROOM.x, SHOWROOM.z - 7.5, 2.4, 2.4],
      ...NEWS_SPOTS.map((k): Cover => [k.x, k.z, 3.2, 5.5]),
      ...ASTROBURGER_COVERS,
      ...STARPORT_COVERS,
      ...ROADSIDE_COVERS,
      ...arenaCovers(),
      ...landmarkCovers(),
      ...exchangeColliders(),
      // In a match room: the cover on the arena floor and the shut gates.
      ...(venue.where === "arena" ? arenaMatchCovers() : []),
      ...props.flatMap((p) => {
        const at = places.get(p.id);
        return at && !hasInterior(p.id) ? [buildingCover(at, p.type)] : [];
      }),
    ],
    [props, places, venue.where],
  );

  const toggleMode = useCallback(() => {
    if (!room || venue.where === "arena") return; // no rovers in a match
    const next: HubMode = myMode === "walk" ? "rover" : "walk";
    room.send("mode", { mode: next });
    setModeFor({ session: room.sessionId, mode: next });
  }, [room, myMode, venue.where]);

  const openPicker = useCallback(() => {
    document.exitPointerLock?.();
    setPicking(true);
  }, []);

  const pickSkin = useCallback(
    (id: string) => {
      setSkin(id);
      saveSkin(id);
      setJoinSkin(id);
      room?.send("skin", { skin: id });
      setPicking(false);
    },
    [room, setJoinSkin],
  );

  // Enter/T = chat, Tab = scores.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const a = document.activeElement;
      // Typing somewhere (chat, the feedback form): those keys are text, not commands.
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return;
      if (e.key === "Enter" || e.key === "t" || e.key === "T") {
        e.preventDefault();
        document.exitPointerLock?.();
        chatInput.current?.focus();
      }
      if (e.key === "Tab") {
        e.preventDefault();
        setScores(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Tab") setScores(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // Speech bubbles change only when a line arrives or expires - not on the HUD clock,
  // so the 3D world isn't re-rendered several times a second for nothing.
  const [bubbleClock, setBubbleClock] = useState(() => Date.now());
  useEffect(() => {
    const expiries = chat.map((l) => l.at + BUBBLE_MS).filter((t) => t > bubbleClock);
    if (expiries.length === 0) return;
    const t = setTimeout(() => setBubbleClock(Date.now()), Math.max(50, Math.min(...expiries) - Date.now()));
    return () => clearTimeout(t);
  }, [chat, bubbleClock]);
  const bubbles = useMemo(() => {
    const out = new Map<string, string>();
    for (const line of chat) if (bubbleClock - line.at < BUBBLE_MS) out.set(line.from, line.text);
    return out;
  }, [chat, bubbleClock]);

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (room && text) room.send("chat", { text });
    setDraft("");
    chatInput.current?.blur();
    setChatOpen(false);
  };

  const getTouch = useCallback(() => touchInput.current, []);
  const openChat = useCallback(() => {
    setChatOpen(true);
    setTimeout(() => chatInput.current?.focus(), 0);
  }, []);
  const toggleScores = useCallback(() => setScores((v) => !v), []);
  const nextView = useCallback(() => {
    touchInput.current.view = true;
  }, []);
  // Up while joining, and after that until the scene has settled (see `arrived`).
  const curtain = status !== "offline" && ((status === "connecting" && !room) || (trip > 0 && !arrived));
  // The 3D world is told while a loading screen is up (scene-ready.ts): behind a closed one the
  // scene is drawn only a few times a second, which leaves the processor to the loading, and
  // the moment one starts to lift every frame is drawn again.
  const hidden = curtain || (door && !doorReady);
  useLayoutEffect(() => {
    setLoadingScreen("way-in", hidden);
    return () => setLoadingScreen("way-in", false);
  }, [hidden]);

  return (
    <div
      ref={rootRef}
      data-touch={touch}
      // The game takes the whole window on every device (over the site header);
      // Exit (desktop) or ☰ → Leave Astroworld (phones) goes back to the site.
      className={`aw-root fixed inset-0 z-[1000] select-none overflow-hidden bg-[#07051a] ${touch ? "touch-none" : ""}`}
    >
      <World3D
        room={room}
        ids={ids}
        look={look}
        mode={myMode}
        bubbles={bubbles}
        colliders={colliders}
        props={props}
        places={places}
        models={models}
        news={news}
        getTouch={getTouch}
        onHud={stores.hud.set}
        onToggleRover={toggleMode}
        respawnSeq={respawnSeq}
        getRespawn={getRespawn}
        arenaMatch={venue.where === "arena"}
        door={door}
        arenaOnly={arenaOnly}
        onGraphicsLost={onGraphicsLost}
        onGraphicsBack={onGraphicsBack}
      />

      {/* the scene behind the front door: covered while it is built, then faded in whole */}
      {door && <div data-aw="door-cover" className={`pointer-events-none absolute inset-0 z-[5] bg-[#07051a] transition-opacity duration-700 ${doorReady ? "opacity-0" : "opacity-100"}`} />}

      {!door && <ArenaMatchHud room={status === "online" ? room : null} venue={venue} touch={touch} onFight={fightInArena} onWatch={watchArena} onLeave={leaveArena} />}
      {matchNote && (
        <div className="pointer-events-none absolute inset-x-0 top-36 z-20 flex justify-center px-2">
          <div className="rounded-lg border border-red-400/60 bg-black/80 px-4 py-2 text-center text-xs text-white">{matchNote}</div>
        </div>
      )}

      {!door && (
      <LiveHud
        room={room}
        status={status}
        online={ids.length}
        propertyCount={props.length}
        placeList={placeList}
        look={look}
        mode={myMode}
        touch={touch}
        picking={picking}
        scores={scores}
        stores={stores}
        onToggleRover={toggleMode}
        onOpenPicker={openPicker}
        onFeedback={openFeedback}
        onChat={openChat}
        onToggleScores={toggleScores}
        onNextView={nextView}
        fullscreen={fullscreen}
        news={news}
        props={props}
        places={places}
        arena={venue.where === "arena"}
      />
      )}

      {/* chat: on phones the log sits beside the minimap and the box opens at the top (the keyboard covers the bottom) */}
      <div
        className={`pointer-events-none absolute z-20 flex flex-col gap-1.5 ${
          touch ? "left-2 right-2 top-[10.5rem] landscape:left-[7.5rem] landscape:right-auto landscape:top-[4.25rem] landscape:w-[38vw]" : "bottom-3 left-3 w-[min(340px,calc(100%-180px))]"
        }`}
      >
        <div className={`pointer-events-none flex flex-col justify-end overflow-hidden text-xs ${touch ? "max-h-16" : "max-h-36"}`}>
          {chat.slice(touch ? -3 : -7).map((line) => (
            <div key={line.id} className="mb-0.5 w-fit max-w-full rounded bg-black/55 px-2 py-0.5 text-white">
              <CrewTag tag={line.crewTag} color={line.crewColor} />
              <span className="font-semibold" style={{ color: line.color }}>
                {line.name}:
              </span>{" "}
              {line.text}
            </div>
          ))}
        </div>
        {!touch && !door && (
          <form onSubmit={sendChat} className="pointer-events-auto">
            <input
              ref={chatInput}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.blur();
              }}
              maxLength={CHAT_MAX_LENGTH}
              disabled={!room}
              placeholder={!room ? "Chat offline" : "Chat (Enter or T)"}
              className="w-full rounded-lg border border-violet-400/40 bg-[#0c0720]/85 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-violet-400 focus:outline-none"
            />
          </form>
        )}
      </div>
      {touch && chatOpen && (
        <form onSubmit={sendChat} className="absolute inset-x-2 top-2 z-40 flex gap-2">
          <input
            ref={chatInput}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => setChatOpen(false)}
            maxLength={CHAT_MAX_LENGTH}
            disabled={!room}
            enterKeyHint="send"
            autoComplete="off"
            placeholder="Say something…"
            // 16px text: anything smaller makes iPhones zoom the page in when the box is tapped.
            className="min-w-0 flex-1 rounded-lg border border-violet-400 bg-black/95 px-3 py-2.5 text-base text-white placeholder:text-white/40 focus:outline-none"
          />
          {/* pointerdown, not click: the tap must land before the box loses focus and closes */}
          <button type="submit" onPointerDown={(e) => e.preventDefault()} className="rounded-lg bg-violet-600 px-4 text-sm font-bold text-white">
            Send
          </button>
        </form>
      )}

      {/* touch controls */}
      {touch && room && !picking && (
        <TouchLayer input={touchInput} hudStore={stores.hud} rover={myMode === "rover"} onToggleRover={toggleMode} />
      )}
      {touch && turnHint && room && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[45%] z-20 hidden justify-center portrait:flex">
          <div className="gh-panel !rounded-full px-3 py-1.5 text-xs">↻ Turn your phone sideways for a wider view</div>
        </div>
      )}

      {door && (
        <FrontDoor
          look={look}
          handle={playerName}
          touch={touch}
          muted={muted}
          onToggleSound={() => {
            startAudio();
            setMuted(!muted);
          }}
          onFight={enterFight}
          onExplore={enterWorld}
          onPickChimp={openPicker}
          onFeedback={openFeedback}
          paused={picking || feedback}
          note={graphics.safe ? "Lighter graphics are on: the game closed by itself on this device last time." : undefined}
        />
      )}

      {picking && <CharacterPicker current={skin} owned={owned} onPick={pickSkin} onClose={() => setPicking(false)} />}
      {feedback && (
        <FeedbackForm
          context={{ where: door ? "door" : venue.where === "arena" ? "arena" : "world", touch, quality: quality().tier, online: status === "online" }}
          onClose={closeFeedback}
        />
      )}

      {/*
        On the way in: one calm, solid screen until the place is whole, never a half-built
        world with dead controls. It stays in the page and fades, so the scene is revealed
        rather than switched on.
      */}
      {!door && (
        <div
          data-aw="curtain"
          aria-hidden={!curtain}
          className={`absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-[#07051a] text-white transition-opacity duration-500 ${curtain ? "opacity-100" : "pointer-events-none opacity-0"}`}
        >
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-violet-400/30 border-t-violet-300" />
          <div className="text-center">
            <div className="gh-title text-2xl tracking-[0.25em] text-violet-100 drop-shadow-[0_0_16px_rgba(181,123,255,0.8)]">Astroworld</div>
            <div className="mt-1 text-xs text-white/60">{venue.where === "arena" ? "Walking out into the Arena…" : "Landing in the Core…"}</div>
          </div>
          <LoadingBar key={trip} up={curtain} expect={venue.where === "arena" ? ARENA_FILES : WORLD_FILES} />
        </div>
      )}

      {/* A first visit to the open world: the opening briefing, read while the world loads behind it (story.tsx). */}
      {!door && venue.where !== "arena" && !picking && status !== "offline" && <Briefing />}

      {/* the device took the graphics away: nothing behind this is being drawn any more */}
      {graphicsLost && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/85 p-4">
          <div className="gh-panel gh-panel-solid max-w-sm p-5 text-center text-sm text-white">
            <div className="gh-title text-lg">{graphicsLost === "background" ? "The game was paused" : "The graphics stopped"}</div>
            <p className="mt-2 text-white/70">
              {graphicsLost === "background"
                ? "Your device set the game's graphics aside while you were away. Reload to pick it up again."
                : "Your device took the game's graphics away, usually because it ran short of memory. Reloading starts the game again on lighter settings."}
            </p>
            <button
              type="button"
              onClick={() => {
                // Lighter settings for a week only when it happened in front of the player.
                if (graphicsLost === "front") rememberSafe();
                window.location.reload();
              }}
              className="gh-btn gh-gold mt-4"
            >
              Reload
            </button>
          </div>
        </div>
      )}

      {/* connection problems */}
      {status === "offline" && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4">
          <div className="gh-panel gh-panel-solid max-w-sm p-5 text-center text-sm">
            <div className="gh-title text-lg">Astroworld is offline</div>
            <p className="mt-2 text-white/70">{error}</p>
            {process.env.NODE_ENV !== "production" && (
              <p className="mt-2 text-xs text-white/50">
                Dev tip: start the game server with <code className="text-amber-300">npm run server:dev</code>
              </p>
            )}
            <button type="button" onClick={retry} className="gh-btn gh-gold mt-4">
              Try again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
