"use client";

/**
 * NPCs: the team's rigged characters on duty around Astroworld, plus the
 * companion pets in the Core. Their routes are driven by wall-clock time, so
 * every player sees each NPC in the same place without any server traffic.
 *
 * Posts follow the delivery's folders: Security guards the Core's gates,
 * Military patrols the plaza, the Weapon Specialist works the armory, the
 * Foundry hand works a foundry, the Comms Operator runs a comms tower, and
 * the Bounty Hunter stalks the open ground between the Core and the districts.
 *
 * Walk up to one and press E (or tap Talk) to talk: it stops, turns to face
 * you and opens its dialogue (npc-dialog.tsx). The talk state lives in this
 * module so the 3D scene and the HUD share it without re-rendering the world.
 *
 * NPCs can't be shot and don't block movement.
 */

import { memo, Suspense, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ARENA, characterById, groundHeight, ROAD_ANGLES, SAFE_RADIUS, type Placement } from "@chimp-arena/shared";
import { CharacterBody } from "./character-body";
import { idlePose, type PoseInput } from "./chimp-rig";
import { NearLabel } from "./items";
import { EnvModel, Pet, type PetId } from "./env-models";
import type { WorldProperty } from "./buildings";
import { sfx } from "./audio";
import { chapter1Done, chapter2Done, HIDEOUT, isDone, storyStore, type StoryState } from "./story-state";
import { ModelErrorBoundary } from "./model-error-boundary";
import { Nearby, playerSpot } from "./nearby";
import { quality } from "./quality";

type XZ = [number, number];

type Route =
  /** Walk A -> B, wait, walk back, wait. */
  | { kind: "line"; a: XZ; b: XZ; pause: number }
  /** Walk a circle around c. */
  | { kind: "circle"; c: XZ; r: number; dir: 1 | -1 }
  /** Stand at a spot facing a heading. */
  | { kind: "post"; at: XZ; face: number };

export interface NpcSpec {
  key: string;
  characterId: string;
  role: string;
  route: Route;
  /** Walking speed, m/s. */
  speed: number;
  /** Seconds offset so copies of one route don't move in step. */
  phase: number;
  /** Carries a rifle (security, military, bounty hunter). */
  armed?: boolean;
  /** Not a character: something to use (news kiosk, a property, a ship to board). */
  kind?: "npc" | "news" | "property" | "port" | "trial";
  /** Instead of opening a panel, E runs this (e.g. start an Arena trial). */
  onUse?: () => void;
  /** How close you must be to use it, metres (default TALK_RANGE). */
  range?: number;
  /** For kind "property": the property it opens. */
  property?: WorldProperty;
  /** For kind "port": where this ship/pad sits (its starport or dock id). */
  portId?: string;
  /** Shown in the prompt instead of the character's name. */
  title?: string;
  /** Part of the current story chapter (highlighted on the map). */
  story?: boolean;
}

/** A point `local` metres in front of/beside a building lot, in world space. */
export function atLot(place: Placement, local: XZ): XZ {
  const c = Math.cos(place.ry);
  const s = Math.sin(place.ry);
  return [place.x + local[0] * c + local[1] * s, place.z - local[0] * s + local[1] * c];
}

function firstOfType(props: WorldProperty[], places: Map<string, Placement>, type: string, zone?: string): Placement | null {
  const p = props.filter((x) => x.type === type && (!zone || x.zone === zone)).sort((a, b) => a.id.localeCompare(b.id))[0];
  return p ? (places.get(p.id) ?? null) : null;
}

export function npcSpecs(props: WorldProperty[], places: Map<string, Placement>): NpcSpec[] {
  const out: NpcSpec[] = [];

  // Security: a guard pacing across each Core gate.
  ROAD_ANGLES.forEach((a, i) => {
    const r = SAFE_RADIUS - 3;
    const cx = Math.sin(a) * r;
    const cz = Math.cos(a) * r;
    const px = Math.cos(a) * 6; // across the road
    const pz = -Math.sin(a) * 6;
    out.push({
      key: `guard-${i}`,
      characterId: "std-astrogaurd-safu-security",
      role: "Astroguard · Gate security",
      route: { kind: "line", a: [cx - px, cz - pz], b: [cx + px, cz + pz], pause: 3 },
      speed: 1.6,
      phase: i * 4.3,
      armed: true,
    });
  });

  // Military: patrols the plaza between the Exchange and the property ring.
  out.push({ key: "military", characterId: "std-castro", role: "Military · Core patrol", route: { kind: "circle", c: [0, 0], r: 72, dir: 1 }, speed: 1.7, phase: 0, armed: true });

  // Astroburger: Drink Mixer works the terrace in front of the diner (see astroburger.tsx).
  out.push({
    key: "astroburger-staff",
    characterId: "std-drink-mixer",
    role: "Astroburger · front of house",
    route: { kind: "line", a: [-7, -49], b: [7, -49], pause: 4 },
    speed: 1.2,
    phase: 0,
  });

  // Bounty Hunter: stalks the open ground outside the safe zone.
  out.push({ key: "bounty", characterId: "std-death", role: "Bounty Hunter", route: { kind: "circle", c: [0, 0], r: 230, dir: -1 }, speed: 2.4, phase: 0, armed: true });

  // Workers at their buildings: pacing the front of the lot.
  const workers: [string, string, string][] = [
    ["armory", "std-weapon-specialist-ryan", "Weapon Specialist · Armory"],
    ["foundry", "std-undercover-dave", "Foundry hand"],
    ["tower", "std-techno-left-the-building", "Comms Operator"],
  ];
  for (const [type, characterId, role] of workers) {
    const place = firstOfType(props, places, type);
    if (!place) continue;
    out.push({
      key: `worker-${type}`,
      characterId,
      role,
      route: { kind: "line", a: atLot(place, [-5.5, 8]), b: atLot(place, [1.5, 8]), pause: 5 },
      speed: 1.3,
      phase: 0,
    });
  }
  // Founders Club II ("Chimp Club"): a doorman at the steps and two guests outside.
  // Positions are lot-local [x, metres in front]; the rope line and kiosks are in founders-club.tsx.
  const club = places.get("core-founders-club-2");
  if (club) {
    out.push({
      key: "club-doorman",
      characterId: "std-big-time-danny",
      role: "Chimp Club · Doorman",
      route: { kind: "line", a: atLot(club, [-1.3, 5.9]), b: atLot(club, [1.5, 5.9]), pause: 7 },
      speed: 0.9,
      phase: 0,
    });
    out.push({
      key: "club-guest-lucian",
      characterId: "rare-lucian",
      role: "Chimp Club · Member",
      route: { kind: "line", a: atLot(club, [-4.8, 7.4]), b: atLot(club, [3.4, 8.0]), pause: 6 },
      speed: 1.0,
      phase: 2.5,
    });
    out.push({
      key: "club-guest-aria",
      characterId: "rare-aria",
      role: "Chimp Club · Guest",
      route: { kind: "line", a: atLot(club, [6.2, 0.6]), b: atLot(club, [6.2, 5.2]), pause: 8 },
      speed: 0.9,
      phase: 5,
    });
  }
  // Loft L09: its resident, out front by the foot of the stairs (see loft-l09.tsx).
  const loft = places.get("core-l09");
  if (loft) {
    out.push({
      key: "loft-resident",
      characterId: "std-alisa",
      role: "Loft L09 · Resident",
      route: { kind: "line", a: atLot(loft, [-4.2, 6.6]), b: atLot(loft, [-0.6, 6.9]), pause: 9 },
      speed: 0.9,
      phase: 1.5,
    });
  }
  // The Box: two of the people who live in the stack, out front (see the-box.tsx).
  const box = places.get("core-am12");
  if (box) {
    out.push({
      key: "box-sneako",
      characterId: "std-sneako",
      role: "The Box · Resident",
      route: { kind: "line", a: atLot(box, [-5.2, 6.3]), b: atLot(box, [-0.8, 6.7]), pause: 7 },
      speed: 1.1,
      phase: 0.8,
    });
    out.push({
      key: "box-missy",
      characterId: "std-missy-wif-you",
      role: "The Box · Resident",
      route: { kind: "line", a: atLot(box, [1.6, 6.0]), b: atLot(box, [5.6, 6.5]), pause: 8 },
      speed: 0.9,
      phase: 4,
    });
  }
  // Marketing Station: the presenter and a camera operator out front (see marketing-station.tsx).
  const station = places.get("core-marketing-station");
  if (station) {
    out.push({
      key: "station-presenter",
      characterId: "rare-ella",
      role: "Chimp Arena Live · Presenter",
      route: { kind: "line", a: atLot(station, [-2.6, 6.2]), b: atLot(station, [1.8, 6.6]), pause: 8 },
      speed: 1.0,
      phase: 1,
    });
    out.push({
      key: "station-crew",
      characterId: "std-asher",
      role: "Chimp Arena Live · Camera",
      route: { kind: "line", a: atLot(station, [3.2, 6.9]), b: atLot(station, [5.8, 6.2]), pause: 10 },
      speed: 0.9,
      phase: 3.5,
    });
  }
  // The two Core bars: a host and a regular outside each (see neon-cantina.tsx, gravity-well-lounge.tsx).
  const cantina = places.get("core-nc4");
  if (cantina) {
    out.push({
      key: "cantina-host",
      characterId: "rare-deezy-chimp",
      role: "Orbital Drift · Host",
      route: { kind: "line", a: atLot(cantina, [-3.6, 5.5]), b: atLot(cantina, [2.4, 5.8]), pause: 8 },
      speed: 1.0,
      phase: 0.5,
    });
    out.push({
      key: "cantina-regular",
      characterId: "std-dan-the-bolt",
      role: "Orbital Drift · Regular",
      route: { kind: "line", a: atLot(cantina, [3.4, 6.7]), b: atLot(cantina, [5.4, 5.5]), pause: 11 },
      speed: 0.9,
      phase: 4,
    });
    // In the Story Room behind the bar (neon-cantina-room.tsx): paces between the crew wall and the booths.
    out.push({
      key: "cantina-storyteller",
      characterId: "rare-soloman",
      role: "Orbital Drift · Storyteller",
      route: { kind: "line", a: atLot(cantina, [-2.6, -3.75]), b: atLot(cantina, [3.2, -3.75]), pause: 14 },
      speed: 0.7,
      phase: 2,
    });
  }
  const lounge = places.get("core-gravity-well");
  if (lounge) {
    out.push({
      key: "lounge-hostess",
      characterId: "rare-eva",
      role: "Gravity Well Lounge · Hostess",
      route: { kind: "line", a: atLot(lounge, [-4.6, 5.2]), b: atLot(lounge, [-0.8, 5.6]), pause: 9 },
      speed: 0.9,
      phase: 2,
    });
    out.push({
      key: "lounge-regular",
      characterId: "std-pompus-the-first",
      role: "Gravity Well Lounge · Regular",
      route: { kind: "line", a: atLot(lounge, [1.2, 6.3]), b: atLot(lounge, [4.6, 5.8]), pause: 10 },
      speed: 0.9,
      phase: 6,
    });
  }
  return out;
}

/* ------------------------------ talking ------------------------------ */

/** Within this many metres of an NPC you can talk to it. */
export const TALK_RANGE = 4.5;

export interface NpcTalkState {
  /** NPC close enough to talk to (key), if any. */
  near: string | null;
  /** NPC being talked to (key), if any. */
  talking: string | null;
}

interface NpcRuntime {
  spec: NpcSpec;
  x: number;
  z: number;
  /** Seconds the NPC's route clock has been held back (it pauses while talking). */
  offset: number;
}

const live = new Map<string, NpcRuntime>();
// Dev QA only: scripts/astroworld-snapshot.mjs reads NPC positions from here.
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") Object.assign(window, { __awNpcs: live });
const player = playerSpot;
/**
 * A walker gets a body within this many metres when the world is streamed (Low graphics):
 * where Low's fog begins. Further off they are six pixels tall on a phone, and in the haze.
 */
const BODY_RANGE = 110;
let talk: NpcTalkState = { near: null, talking: null };
const talkSubs = new Set<() => void>();

function setTalk(next: NpcTalkState) {
  if (next.near === talk.near && next.talking === talk.talking) return;
  talk = next;
  talkSubs.forEach((cb) => cb());
}

export const npcTalkStore = {
  get: (): NpcTalkState => talk,
  subscribe: (cb: () => void) => {
    talkSubs.add(cb);
    return () => void talkSubs.delete(cb);
  },
};

/**
 * Something fixed in the world you can use with E, like an NPC you talk to
 * (the news kiosk). Returns the unregister function.
 */
export function registerInteractable(spec: NpcSpec, x: number, z: number): () => void {
  live.set(spec.key, { spec, x, z, offset: 0 });
  return () => void live.delete(spec.key);
}

/** Where every character NPC is right now (for the world map). */
export function npcPositions(): { name: string; x: number; z: number; story: boolean }[] {
  const out: { name: string; x: number; z: number; story: boolean }[] = [];
  for (const n of live.values()) {
    if (n.spec.kind && n.spec.kind !== "npc") continue;
    out.push({ name: characterById(n.spec.characterId).name, x: n.x, z: n.z, story: !!n.spec.story });
  }
  return out;
}

/** The local player's position, as last tracked (for objective markers). */
export function playerPosition(): { x: number; z: number } {
  return player;
}

/** Where an NPC or fixed interactable is right now (for objective markers). */
export function npcPosition(key: string): { x: number; z: number } | null {
  const n = live.get(key);
  return n ? { x: n.x, z: n.z } : null;
}

/** Nearest registered interactable whose key starts with `prefix`. */
export function nearestWithPrefix(prefix: string, x: number, z: number): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const [key, n] of live) {
    if (!key.startsWith(prefix)) continue;
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bd) {
      bd = d;
      best = { x: n.x, z: n.z };
    }
  }
  return best;
}

export function npcSpec(key: string | null): NpcSpec | null {
  return key ? (live.get(key)?.spec ?? null) : null;
}

/** Called every frame with the local player's position: finds who's in talking range. */
export function trackPlayerForNpcs(x: number, z: number) {
  // Dev QA only: window.__awNpcQa = "<npc key>" pretends the player stands next to that NPC.
  const qa = process.env.NODE_ENV !== "production" ? (globalThis as { __awNpcQa?: string }).__awNpcQa : undefined;
  const target = qa ? live.get(qa) : undefined;
  if (target) {
    x = target.x + 2;
    z = target.z + 2;
  }
  player.x = x;
  player.z = z;
  let near: string | null = null;
  // Nearest thing in its own range (a property's frontage is wider than an
  // NPC). People win ties with places: someone standing in front of a lot
  // should be the one you talk to, not the lot.
  let best = Infinity;
  for (const [key, n] of live) {
    const d = Math.hypot(n.x - x, n.z - z);
    const score = !n.spec.kind || n.spec.kind === "npc" ? d - 4 : d;
    if (d < (n.spec.range ?? TALK_RANGE) && score < best) {
      best = score;
      near = key;
    }
  }
  let talking = talk.talking;
  // Walking away ends the conversation.
  if (talking) {
    const n = live.get(talking);
    if (!n || Math.hypot(n.x - x, n.z - z) > (n.spec.range ?? TALK_RANGE) + 3) talking = null;
  }
  setTalk({ near, talking });
}

/** E key / Talk button: start talking to the nearby NPC, or stop. Returns true if a talk started. */
export function toggleTalk(): boolean {
  if (talk.talking) {
    setTalk({ ...talk, talking: null });
    return false;
  }
  if (talk.near) {
    const action = live.get(talk.near)?.spec.onUse;
    if (action) {
      action();
      return false;
    }
    setTalk({ ...talk, talking: talk.near });
    sfx.ui();
    return true;
  }
  return false;
}

export function endTalk() {
  if (talk.talking) setTalk({ ...talk, talking: null });
}

/* ------------------------------ movement ------------------------------ */

/** Move an NPC along its route; it pauses and faces the player while being talked to. */
function stepNpc(rt: NpcRuntime, dt: number, g: THREE.Group | null, pose: PoseInput) {
  if (!g) return;
  const spec = rt.spec;
  const talking = talk.talking === spec.key;
  if (talking) rt.offset -= dt; // hold the route clock still
  const t = Date.now() / 1000 + spec.phase + rt.offset;
  const r = spec.route;
  let x = 0;
  let z = 0;
  let heading = 0;
  let moving = false;
  if (r.kind === "post") {
    [x, z] = r.at;
    heading = r.face;
  } else if (r.kind === "circle") {
    const ang = ((t * spec.speed) / r.r) * r.dir;
    x = r.c[0] + Math.sin(ang) * r.r;
    z = r.c[1] + Math.cos(ang) * r.r;
    heading = ang + (r.dir * Math.PI) / 2;
    moving = true;
  } else {
    const dx = r.b[0] - r.a[0];
    const dz = r.b[1] - r.a[1];
    const len = Math.hypot(dx, dz) || 1;
    const leg = len / spec.speed;
    const cycle = 2 * (leg + r.pause);
    const u = ((t % cycle) + cycle) % cycle;
    let f: number;
    if (u < leg) {
      f = u / leg;
      heading = Math.atan2(dx, dz);
      moving = true;
    } else if (u < leg + r.pause) {
      f = 1;
      heading = Math.atan2(dx, dz) + 2.6; // turned half back, looking around
    } else if (u < 2 * leg + r.pause) {
      f = 1 - (u - leg - r.pause) / leg;
      heading = Math.atan2(-dx, -dz);
      moving = true;
    } else {
      f = 0;
      heading = Math.atan2(-dx, -dz) + 2.6;
    }
    x = r.a[0] + dx * f;
    z = r.a[1] + dz * f;
  }
  if (talking) {
    heading = Math.atan2(player.x - x, player.z - z);
    moving = false;
  }
  rt.x = x;
  rt.z = z;
  g.position.set(x, groundHeight(x, z), z);
  // Ease the turn so pauses don't snap.
  const d = Math.atan2(Math.sin(heading - g.rotation.y), Math.cos(heading - g.rotation.y));
  g.rotation.y += d * 0.12;
  pose.speed = moving ? spec.speed : 0;
  pose.armed = !!spec.armed;
  pose.forward = pose.speed;
}

const Npc = memo(function Npc({ spec }: { spec: NpcSpec }) {
  const group = useRef<THREE.Group>(null);
  const pose = useMemo<PoseInput>(() => idlePose(), []);
  const look = useMemo(() => characterById(spec.characterId), [spec.characterId]);
  const getPose = useMemo(() => () => pose, [pose]);
  const rt = useMemo<NpcRuntime>(() => ({ spec, x: 0, z: 0, offset: 0 }), [spec]);
  useEffect(() => {
    live.set(spec.key, rt);
    return () => void live.delete(spec.key);
  }, [spec.key, rt]);
  // Wall-clock time keeps every player's view of the NPC in step.
  useFrame((_, dt) => stepNpc(rt, Math.min(dt, 0.1), group.current, pose));
  return (
    <group ref={group}>
      <Nearby within={BODY_RANGE}>
        <Suspense fallback={null}>
          <CharacterBody look={look} pose={getPose} />
        </Suspense>
      </Nearby>
      <NearLabel title={look.name} sub={`NPC · ${spec.role}`} color="#f59e0b" y={2.45} within={26} />
    </group>
  );
});

const PETS: { id: PetId; at: XZ; size: number; label: string }[] = [
  { id: "astrodog", at: [-17, 28], size: 0.75, label: "Astrodog" },
  { id: "astrokitty", at: [19, 27], size: 0.6, label: "Astrokitty" },
];

/**
 * Chapter 2 characters, placed in the districts as the manhunt unfolds:
 * Bad Mike at a Belt claim, Senex at a Rim dome, Lady Winter at a Helios
 * dock, and Kill Boy Tommy at his hideout once you've followed the trail.
 */
export function storyNpcSpecs(props: WorldProperty[], places: Map<string, Placement>, s: StoryState): NpcSpec[] {
  if (!chapter1Done(s)) return [];
  const out: NpcSpec[] = [];
  const at = (type: string, zone: string, key: string, characterId: string, role: string) => {
    const place = firstOfType(props, places, type, zone);
    if (!place) return;
    out.push({
      key,
      characterId,
      role,
      story: true,
      route: { kind: "line", a: atLot(place, [-3, 12]), b: atLot(place, [3, 12]), pause: 6 },
      speed: 0.9,
      phase: 0,
    });
  };
  at("mining_claim", "The Belt", "story-belt", "rare-bad-mike", "Prison Dock 7 crew · Belt claims");
  at("dome", "Lunar Rim", "story-rim", "rare-senex", "The watcher · Lunar Rim");
  at("dock", "Helios Docks", "story-docks", "rare-lady-winter", "Smuggler · Helios Docks");
  // Chapter 3: Caesar runs the Games from the Arena's east gate.
  if (chapter2Done(s)) {
    out.push({
      key: "story-caesar",
      characterId: "rare-caesar",
      role: "Master of the Games · Imperial Dynasty",
      story: true,
      route: { kind: "line", a: [ARENA.x + ARENA.radius - 3, ARENA.z - 4], b: [ARENA.x + ARENA.radius - 3, ARENA.z + 4], pause: 6 },
      speed: 0.7,
      phase: 0,
    });
  }
  // Tommy waits at the hideout from the moment you learn where it is; he stays
  // there afterwards only if you kept the map with the rebels.
  if (isDone(s, "ch2-docks") && (!s.mapTo || s.mapTo === "rebels")) {
    out.push({
      key: "story-tommy",
      characterId: "chimp-1of1-kill-boy-tommy",
      role: "Wanted · 500,000 $CHIMP",
      story: true,
      armed: true,
      route: { kind: "line", a: [HIDEOUT.x - 3, HIDEOUT.z + 6], b: [HIDEOUT.x + 3, HIDEOUT.z + 6], pause: 5 },
      speed: 0.8,
      phase: 0,
    });
  }
  return out;
}

export const Npcs = memo(function Npcs({ props, places }: { props: WorldProperty[]; places: Map<string, Placement> }) {
  const story = useSyncExternalStore(storyStore.subscribe, storyStore.get, storyStore.get);
  const specs = useMemo(() => [...npcSpecs(props, places), ...storyNpcSpecs(props, places, story)], [props, places, story]);
  const hideoutKnown = isDone(story, "ch2-docks");
  return (
    <group>
      {specs.map((s) => (
        <Npc key={s.key} spec={s} />
      ))}
      {/* Tommy's hideout: a bunker in the open ground between the Belt and the Rim */}
      {hideoutKnown && (
        <group position={[HIDEOUT.x, 0, HIDEOUT.z]}>
          <Nearby within={quality().lotHide}>
            <ModelErrorBoundary fallback={null} what="hideout bunker model">
              <Suspense fallback={null}>
                <EnvModel id="bunker" size={10} />
              </Suspense>
            </ModelErrorBoundary>
          </Nearby>
          <NearLabel title="The hideout" sub="Kill Boy Tommy was here" color="#f59e0b" y={7} within={30} />
        </group>
      )}
      {PETS.map((p) => (
        <group key={p.id} position={[p.at[0], 0, p.at[1]]}>
          <Nearby within={BODY_RANGE}>
            <Suspense fallback={null}>
              <Pet id={p.id} size={p.size} radius={3} speed={0.3} />
            </Suspense>
          </Nearby>
          <NearLabel title={p.label} sub="Companion pet" color="#22d3ee" y={1.6} within={16} />
        </group>
      ))}
    </group>
  );
});
