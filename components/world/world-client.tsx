"use client";

/**
 * The mining world client, rebuilt around a deliberate look and a real
 * game loop instead of a debug view. Same server, same shared rules - the
 * changes are all in what the player sees and how input feels:
 *
 * - Stylised low-poly art direction that needs no external assets: flat-
 *   shaded terrain with per-face colour from each zone's palette, a gradient
 *   dusk sky with stars and a ringed planet, fog, and real shadows. Reads
 *   as intentional rather than placeholder, and stays coherent when Chalk's
 *   GLB characters arrive (swap <Avatar> - nothing else depends on it).
 * - A 3x3 ring of chunks around the player instead of one, so there's no
 *   void at the edge of your current chunk. Terrain is deterministic on the
 *   client (heightAt), so it renders immediately, even past the world edge
 *   as unplayable "outlands" - only deposits wait on the server.
 * - Third-person controls that behave like a shooter: crosshair aiming at
 *   the screen centre (pointer-locked clicks have no cursor position, so
 *   aiming must be a centre raycast), smoothed orbit camera that won't dip
 *   under hills, acceleration rather than instant velocity.
 * - Network discipline: moves sent at 15Hz, not every frame; remote players
 *   interpolated, not snapped; local position reconciled if the server ever
 *   disagrees by more than ordinary lag.
 * - Digging driven by the server's own reply (dig_started.seconds), with a
 *   progress bar and spoken-out-loud errors instead of silence.
 */
import { forwardRef, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Stars } from "@react-three/drei";
import * as THREE from "three";
import { Client } from "@colyseus/sdk";
import { createRoomContext } from "@colyseus/react";
import { Buildings, ZONE_ACCENT } from "@/components/world/buildings";
import type { WorldProperty } from "@/lib/types";
import {
  CHUNK_SIZE,
  DIG_RANGE_METERS,
  FOOTPRINT_RADIUS,
  MAX_SPEED_MPS,
  archetypeFor,
  MiningRoomState,
  TERRAIN_AMPLITUDE,
  WORLD_CHUNKS,
  WORLD_SIZE,
  hash32,
  heightAt,
  mulberry32,
  toChunk,
  zoneAt,
} from "@chimp-arena/shared";
import type {
  DepositKind,
  DigErrorMessage,
  DigResultMessage,
  DigStartedMessage,
  GeneratedChunk,
  ZoneName,
} from "@chimp-arena/shared";

type State = InstanceType<typeof MiningRoomState>;

const { RoomProvider, useRoom, useRoomState, useRoomMessage } = createRoomContext<State>();

const COLYSEUS_URL = process.env.NEXT_PUBLIC_COLYSEUS_URL || "ws://localhost:2567";

// ---------------------------------------------------------------- look ---

const SKY_TOP = "#0b0920";
const SKY_HORIZON = "#86677f";
const SKY_BOTTOM = "#241a29";
const FOG_NEAR = 70;
const FOG_FAR = 360;

interface Palette {
  low: string;
  high: string;
  rock: string;
}

const ZONE_PALETTE: Record<ZoneName, Palette> = {
  "Astroworld Core": { low: "#2e2350", high: "#9a86c9", rock: "#4a3d6e" },
  "Helios Docks": { low: "#1c3940", high: "#7fb3ad", rock: "#34525a" },
  "The Belt": { low: "#3d2414", high: "#c98b4a", rock: "#5a3a24" },
  "Lunar Rim": { low: "#2e323c", high: "#c4c9d4", rock: "#4b505c" },
};
const OUTLANDS: Palette = { low: "#15121b", high: "#3e3846", rock: "#26222c" };

const ORE_COLOR: Record<DepositKind, string> = { gold: "#ffcf4a", diamond: "#7ef0ff", ruby: "#ff4f7a" };
const ORE_LABEL: Record<DepositKind, string> = { gold: "Gold", diamond: "Diamond", ruby: "Ruby" };

const TERRAIN_SEGMENTS = 48;
const ROCKS_PER_CHUNK = 70;

// ------------------------------------------------------------- control ---

/** A shade under the server's speed cap, so ordinary frame jitter never
 *  trips it. */
const WALK_SPEED = MAX_SPEED_MPS * 0.92;
const ACCELERATION = 10;
const SEND_INTERVAL = 1 / 15;
/** Past ordinary lag (~1m at 15Hz) - only a rejected move gets us here. */
const RECONCILE_DISTANCE = 6;
const CAM_DISTANCE = 6.5;
const PIVOT_HEIGHT = 1.7;
const SHOULDER_OFFSET = 0.7;
const PITCH_MIN = -0.15;
const PITCH_MAX = 1.15;
const MOUSE_SENSITIVITY = 0.0022;
const AIM_MAX_DISTANCE = 40;
/** Client-side margin under the server's range, so a prompt that says
 *  "in range" can't be rejected as out of range a moment later. */
const CLIENT_DIG_RANGE = DIG_RANGE_METERS - 0.3;
/** How close (beyond its footprint) you must be to a building to use it. */
const PROPERTY_REACH = 9;
/** Re-poll so a sale made elsewhere shows up in the world without a reload. */
const PROPERTY_REFRESH_MS = 60_000;
/** Keep a body's width between the player and a wall. */
const PLAYER_RADIUS = 0.5;

// ----------------------------------------------------------------- HUD ---

/** Whatever the crosshair is on: an ore deposit or a property's building. */
type HoverInfo =
  | { type: "deposit"; id: string; ore: DepositKind; inRange: boolean }
  | { type: "property"; id: string; property: WorldProperty; inRange: boolean };
interface DigInfo {
  depositId: string;
  kind: DepositKind;
  seconds: number;
  nonce: number;
}
interface Toast {
  id: number;
  text: string;
  tone: "good" | "bad" | "info";
}
interface Hud {
  onLock(locked: boolean): void;
  onZone(zone: ZoneName): void;
  onHover(hover: HoverInfo | null): void;
  onDig(dig: DigInfo | null): void;
  onOre(kind: DepositKind, amount: number): void;
  toast(text: string, tone?: Toast["tone"]): void;
}

const DIG_ERROR_TEXT: Record<DigErrorMessage["reason"], string> = {
  out_of_range: "Too far - move closer",
  not_ready: "Not ready yet",
  unknown_deposit: "That node isn't available",
  not_digging: "That dig was interrupted",
};

// ------------------------------------------------------------- helpers ---

function inWorldChunk(cx: number, cy: number) {
  return cx >= 0 && cy >= 0 && cx < WORLD_CHUNKS && cy < WORLD_CHUNKS;
}

function lerpAngle(from: number, to: number, t: number) {
  let delta = (to - from + Math.PI) % (Math.PI * 2);
  if (delta < 0) delta += Math.PI * 2;
  return from + (delta - Math.PI) * t;
}

/** Low-poly terrain for one chunk: world-space vertices from the shared
 *  heightAt (so seams between chunks match exactly), split into flat faces
 *  each coloured by height within the zone's palette, darkened on slopes. */
function buildTerrain(cx: number, cy: number): THREE.BufferGeometry {
  const palette = inWorldChunk(cx, cy) ? ZONE_PALETTE[zoneAt(cx, cy)] : OUTLANDS;
  const plane = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
  plane.rotateX(-Math.PI / 2);
  plane.translate(cx * CHUNK_SIZE + CHUNK_SIZE / 2, 0, cy * CHUNK_SIZE + CHUNK_SIZE / 2);
  const grid = plane.attributes.position;
  for (let i = 0; i < grid.count; i++) grid.setY(i, heightAt(grid.getX(i), grid.getZ(i)));

  const geometry = plane.toNonIndexed();
  plane.dispose();

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const low = new THREE.Color(palette.low);
  const high = new THREE.Color(palette.high);
  const color = new THREE.Color();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const rand = mulberry32(hash32(`terrain-color:${cx}:${cy}`));

  for (let v = 0; v < pos.count; v += 3) {
    a.fromBufferAttribute(pos, v);
    b.fromBufferAttribute(pos, v + 1);
    c.fromBufferAttribute(pos, v + 2);
    const height = (a.y + b.y + c.y) / 3;
    const t = THREE.MathUtils.clamp((height + TERRAIN_AMPLITUDE) / (2 * TERRAIN_AMPLITUDE), 0, 1);
    const normal = ab.subVectors(b, a).cross(ac.subVectors(c, a)).normalize();
    const steepness = 1 - Math.abs(normal.y);
    color.copy(low).lerp(high, Math.pow(t, 1.15));
    color.multiplyScalar(0.9 + rand() * 0.16 - steepness * 0.6);
    for (let k = 0; k < 3; k++) {
      colors[(v + k) * 3] = color.r;
      colors[(v + k) * 3 + 1] = color.g;
      colors[(v + k) * 3 + 2] = color.b;
    }
  }

  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// Shared across every deposit, never per-instance.
const CRYSTAL_GEOMETRY = new THREE.OctahedronGeometry(1, 0);
const BASE_ROCK_GEOMETRY = new THREE.DodecahedronGeometry(1, 0);
const HIT_PROXY_GEOMETRY = new THREE.SphereGeometry(1.4, 8, 6);
const CRYSTAL_MATERIAL: Record<DepositKind, THREE.MeshStandardMaterial> = {
  gold: crystalMaterial(ORE_COLOR.gold),
  diamond: crystalMaterial(ORE_COLOR.diamond),
  ruby: crystalMaterial(ORE_COLOR.ruby),
};
const BASE_ROCK_MATERIAL = new THREE.MeshStandardMaterial({ color: "#2a2430", roughness: 1, flatShading: true });

function crystalMaterial(color: string) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.1,
    roughness: 0.25,
    metalness: 0.1,
    flatShading: true,
  });
}

/** depositId -> performance.now() of its last successful dig, for the
 *  "you just mined this" pulse. */
const minedPulses = new Map<string, number>();

/** Matches the server's own spawn (MiningRoom.ts onJoin). */
const SPAWN_X = WORLD_SIZE / 2;
const SPAWN_Z = WORLD_SIZE / 2;
const SPAWN_CHUNK = toChunk(SPAWN_X, SPAWN_Z);

/** Per-frame scratch space, reused so the frame loop allocates nothing.
 *  Module-level is safe: only one world is ever mounted at a time. */
const SCRATCH = {
  forward: new THREE.Vector3(),
  right: new THREE.Vector3(),
  pivot: new THREE.Vector3(),
  desiredCam: new THREE.Vector3(),
  raycaster: new THREE.Raycaster(),
  screenCenter: new THREE.Vector2(0, 0),
};

// ------------------------------------------------------------ the sky ---

function SkyRig() {
  const group = useRef<THREE.Group>(null);
  const { camera } = useThree();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color(SKY_TOP) },
          horizon: { value: new THREE.Color(SKY_HORIZON) },
          bottom: { value: new THREE.Color(SKY_BOTTOM) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        // Tone mapping + colour space applied the same way as the lit,
        // fogged scene, so the horizon here matches the fog colour exactly.
        fragmentShader: /* glsl */ `
          uniform vec3 top;
          uniform vec3 horizon;
          uniform vec3 bottom;
          varying vec3 vDir;
          void main() {
            float h = normalize(vDir).y;
            vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.55)) : mix(horizon, bottom, pow(-h, 0.4));
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );

  useFrame(() => {
    group.current?.position.copy(camera.position);
  });

  return (
    <group ref={group}>
      <mesh material={material} renderOrder={-1}>
        <sphereGeometry args={[900, 32, 16]} />
      </mesh>
      <Stars radius={600} depth={80} count={2500} factor={5} saturation={0} fade speed={0.3} />
      {/* A ringed gas giant hanging over the horizon - it's Astroworld. */}
      <group position={[-420, 190, -540]} rotation={[0.35, 0.2, -0.25]}>
        <mesh>
          <sphereGeometry args={[95, 48, 32]} />
          <meshStandardMaterial color="#b48cf2" emissive="#4b2b7a" emissiveIntensity={0.6} fog={false} />
        </mesh>
        <mesh rotation={[Math.PI / 2.3, 0, 0]}>
          <ringGeometry args={[128, 180, 96]} />
          <meshBasicMaterial color="#e6c79a" transparent opacity={0.4} side={THREE.DoubleSide} fog={false} />
        </mesh>
      </group>
    </group>
  );
}

/** Shadow-casting sun that follows the player, so a small, sharp shadow
 *  frustum covers what's actually on screen instead of a blurry giant one
 *  stretched over the whole world. */
function SunRig({ follow }: { follow: RefObject<THREE.Vector3> }) {
  const light = useRef<THREE.DirectionalLight>(null);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const p = follow.current;
    l.position.set(p.x + 70, p.y + 55, p.z + 35);
    l.target.position.copy(p);
    l.target.updateMatrixWorld();
  });
  return (
    <directionalLight
      ref={light}
      color="#ffd6a8"
      intensity={2.2}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-45}
      shadow-camera-right={45}
      shadow-camera-top={45}
      shadow-camera-bottom={-45}
      shadow-camera-near={1}
      shadow-camera-far={250}
      shadow-bias={-0.0004}
      shadow-normalBias={0.05}
    />
  );
}

// ------------------------------------------------------------ terrain ---

function TerrainChunk({ cx, cy }: { cx: number; cy: number }) {
  const geometry = useMemo(() => buildTerrain(cx, cy), [cx, cy]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors flatShading roughness={0.95} metalness={0.02} />
    </mesh>
  );
}

function RockField({
  cx,
  cy,
  avoid,
}: {
  cx: number;
  cy: number;
  /** Building footprints - a rock that would poke through one is hidden. */
  avoid: Array<{ x: number; z: number; r: number }>;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const color = inWorldChunk(cx, cy) ? ZONE_PALETTE[zoneAt(cx, cy)].rock : OUTLANDS.rock;

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    // Deterministic per chunk (and every client has the same plots), so
    // every client sees the same rocks.
    const rand = mulberry32(hash32(`rocks:${cx}:${cy}`));
    const dummy = new THREE.Object3D();
    for (let i = 0; i < ROCKS_PER_CHUNK; i++) {
      const x = cx * CHUNK_SIZE + rand() * CHUNK_SIZE;
      const z = cy * CHUNK_SIZE + rand() * CHUNK_SIZE;
      const s = 0.35 + Math.pow(rand(), 3) * 3.2;
      const rx = rand() * Math.PI;
      const ry = rand() * Math.PI;
      const rz = rand() * Math.PI;
      const squash = 0.55 + rand() * 0.6;
      const blocked = avoid.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + s + 1);
      dummy.position.set(x, heightAt(x, z) + s * 0.15, z);
      dummy.rotation.set(rx, ry, rz);
      // Still consume the same random numbers either way, so hiding one
      // rock never reshuffles the rest of the chunk.
      if (blocked) dummy.scale.setScalar(0);
      else dummy.scale.set(s, s * squash, s);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [cx, cy, avoid]);

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, ROCKS_PER_CHUNK]} castShadow receiveShadow>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color={color} roughness={1} flatShading />
    </instancedMesh>
  );
}

// ----------------------------------------------------------- deposits ---

interface Placement {
  id: string;
  kind: DepositKind;
  x: number;
  y: number;
  z: number;
  phase: number;
  crystals: Array<{ position: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number] }>;
}

function ChunkDeposits({ chunk }: { chunk: GeneratedChunk }) {
  const groups = useRef<Array<THREE.Group | null>>([]);

  const placements = useMemo<Placement[]>(
    () =>
      chunk.deposits.map((d) => {
        const x = chunk.cx * CHUNK_SIZE + d.x;
        const z = chunk.cy * CHUNK_SIZE + d.z;
        const rand = mulberry32(hash32(d.id));
        const crystals: Placement["crystals"] = [
          { position: [0, 0.95, 0], rotation: [0, rand() * 3, 0], scale: [0.34, 1.05, 0.34] },
          {
            position: [0.4, 0.55, 0.15],
            rotation: [0, rand() * 3, -0.55],
            scale: [0.22, 0.65, 0.22],
          },
          {
            position: [-0.3, 0.5, -0.3],
            rotation: [0.5, rand() * 3, 0.35],
            scale: [0.2, 0.55, 0.2],
          },
        ];
        return { id: d.id, kind: d.kind, x, y: heightAt(x, z), z, phase: rand() * Math.PI * 2, crystals };
      }),
    [chunk],
  );

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const now = performance.now();
    placements.forEach((p, i) => {
      const g = groups.current[i];
      if (!g) return;
      g.rotation.y = t * 0.35 + p.phase;
      g.position.y = p.y + Math.sin(t * 1.6 + p.phase) * 0.06;
      let scale = 1;
      const minedAt = minedPulses.get(p.id);
      if (minedAt !== undefined) {
        const age = (now - minedAt) / 1000;
        if (age < 0.6) scale = 1 + 0.45 * (1 - age / 0.6);
        else minedPulses.delete(p.id);
      }
      g.scale.setScalar(scale);
    });
  });

  return (
    <>
      {placements.map((p, i) => (
        <group
          key={p.id}
          ref={(el) => {
            groups.current[i] = el;
          }}
          position={[p.x, p.y, p.z]}
          userData={{ depositId: p.id, kind: p.kind, x: p.x, z: p.z }}
        >
          {/* No castShadow on deposit parts: ~200 of these are on screen at
              once, shadows would roughly double their draw calls, and the
              crystals glow anyway. */}
          <mesh
            geometry={BASE_ROCK_GEOMETRY}
            material={BASE_ROCK_MATERIAL}
            position={[0, 0.15, 0]}
            scale={[0.75, 0.45, 0.75]}
            receiveShadow
          />
          {p.crystals.map((c, k) => (
            <mesh
              key={k}
              geometry={CRYSTAL_GEOMETRY}
              material={CRYSTAL_MATERIAL[p.kind]}
              position={c.position}
              rotation={c.rotation}
              scale={c.scale}
            />
          ))}
          {/* Generous invisible target, so aiming at a thin crystal isn't a
              pixel hunt. Raycasting ignores `visible`. */}
          <mesh geometry={HIT_PROXY_GEOMETRY} position={[0, 0.8, 0]} visible={false} />
        </group>
      ))}
    </>
  );
}

// ------------------------------------------------------------ players ---

/** Placeholder character, feet at the origin, facing -Z. Everything that
 *  matters (position, facing, the bob) is driven on this group's ref - when
 *  Chalk's GLB lands, it replaces just what's inside. */
const Avatar = forwardRef<THREE.Group, { suit: string; visor: string }>(function Avatar({ suit, visor }, ref) {
  return (
    <group ref={ref}>
      <group>
        <mesh castShadow position={[0, 0.85, 0]}>
          <capsuleGeometry args={[0.36, 0.72, 6, 14]} />
          <meshStandardMaterial color={suit} roughness={0.55} metalness={0.15} />
        </mesh>
        <mesh castShadow position={[0, 1.72, 0]}>
          <sphereGeometry args={[0.31, 20, 16]} />
          <meshStandardMaterial color={suit} roughness={0.5} metalness={0.1} />
        </mesh>
        <mesh position={[0, 1.74, -0.24]}>
          <boxGeometry args={[0.42, 0.15, 0.12]} />
          <meshStandardMaterial color={visor} emissive={visor} emissiveIntensity={1.4} />
        </mesh>
        <mesh castShadow position={[0, 1.02, 0.36]}>
          <boxGeometry args={[0.48, 0.58, 0.24]} />
          <meshStandardMaterial color="#25222c" roughness={0.8} />
        </mesh>
      </group>
    </group>
  );
});

function bob(group: THREE.Group, moving: boolean, t: number) {
  const body = group.children[0];
  if (body) body.position.y = moving ? Math.abs(Math.sin(t * 10)) * 0.07 : 0;
}

/** Remote players glide toward their latest server position instead of
 *  snapping at the server's patch rate, and turn to face where they move. */
function RemotePlayer({ x, z }: { x: number; z: number }) {
  const ref = useRef<THREE.Group>(null);
  const yaw = useRef(0);
  const placed = useRef(false);

  useFrame(({ clock }, dt) => {
    const g = ref.current;
    if (!g) return;
    if (!placed.current) {
      g.position.set(x, heightAt(x, z), z);
      placed.current = true;
    }
    const k = 1 - Math.exp(-dt * 10);
    const dx = x - g.position.x;
    const dz = z - g.position.z;
    g.position.x += dx * k;
    g.position.z += dz * k;
    g.position.y = heightAt(g.position.x, g.position.z);
    const moving = Math.hypot(dx, dz) > 0.05;
    if (moving) yaw.current = lerpAngle(yaw.current, Math.atan2(-dx, -dz), k);
    g.rotation.y = yaw.current;
    bob(g, moving, clock.elapsedTime);
  });

  return <Avatar ref={ref} suit="#5b8cff" visor="#ffd166" />;
}

// -------------------------------------------------------------- scene ---

function Scene({ hud }: { hud: Hud }) {
  const { room } = useRoom();
  const players = useRoomState((s) => s.players);
  const { camera, gl } = useThree();

  const position = useRef(new THREE.Vector3(SPAWN_X, heightAt(SPAWN_X, SPAWN_Z), SPAWN_Z));
  const velocity = useRef(new THREE.Vector2());
  const yaw = useRef(0);
  const pitch = useRef(0.35);
  const avatarYaw = useRef(0);
  const keys = useRef(new Set<string>());
  const sendTimer = useRef(0);
  const lastSent = useRef({ x: SPAWN_X, z: SPAWN_Z });
  const syncedFromServer = useRef(false);
  const requested = useRef(new Set<string>());
  const zoneRef = useRef<ZoneName | null>(null);
  const hoverRef = useRef<HoverInfo | null>(null);
  const pending = useRef<{ depositId: string; kind: DepositKind } | null>(null);
  const claimTimer = useRef<number | null>(null);
  const me = useRef<THREE.Group>(null);
  const depositRoot = useRef<THREE.Group>(null);
  const buildingRoot = useRef<THREE.Group>(null);

  const [center, setCenter] = useState(SPAWN_CHUNK);
  const [chunks, setChunks] = useState(() => new Map<string, GeneratedChunk>());
  const [properties, setProperties] = useState<WorldProperty[]>([]);

  // Collision circles for every building, from the same footprint the
  // seeding script spaced them by.
  const obstacles = useMemo(
    () => properties.map((p) => ({ x: p.plotX, z: p.plotZ, r: FOOTPRINT_RADIUS[archetypeFor(p.type)] })),
    [properties],
  );
  const propertiesById = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);

  useEffect(() => {
    let active = true;
    const load = () =>
      fetch("/api/world/properties")
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { properties?: WorldProperty[] } | null) => {
          if (active && d?.properties) setProperties(d.properties);
        })
        // A failed poll keeps the buildings we already have rather than
        // emptying the world; the next poll tries again.
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, PROPERTY_REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // ---- server messages
  useRoomMessage("chunk", (c: GeneratedChunk) => {
    setChunks((prev) => new Map(prev).set(`${c.cx}_${c.cy}`, c));
  });

  useRoomMessage("dig_started", (msg: DigStartedMessage) => {
    const p = pending.current;
    if (!p || p.depositId !== msg.depositId) return;
    hud.onDig({ depositId: msg.depositId, kind: p.kind, seconds: msg.seconds, nonce: performance.now() });
    if (claimTimer.current !== null) window.clearTimeout(claimTimer.current);
    // Timed off the server's own number - see DigStartedMessage for why a
    // locally computed wait would hang when others have worked this node.
    claimTimer.current = window.setTimeout(() => {
      room?.send("dig_claim", { depositId: msg.depositId });
    }, msg.seconds * 1000 + 80);
  });

  useRoomMessage("dig_error", (msg: DigErrorMessage) => {
    if (pending.current?.depositId === msg.depositId) pending.current = null;
    if (claimTimer.current !== null) window.clearTimeout(claimTimer.current);
    hud.onDig(null);
    hud.toast(DIG_ERROR_TEXT[msg.reason], "bad");
  });

  useRoomMessage("dig_result", (msg: DigResultMessage) => {
    pending.current = null;
    hud.onDig(null);
    hud.onOre(msg.kind, msg.amount);
    hud.toast(`+${msg.amount} ${ORE_LABEL[msg.kind]}`, "good");
    minedPulses.set(msg.depositId, performance.now());
  });

  // ---- chunk requests: the 3x3 ring around wherever we are
  useEffect(() => {
    if (!room) return;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cx = center.cx + dx;
        const cy = center.cy + dy;
        const key = `${cx}_${cy}`;
        if (!inWorldChunk(cx, cy) || requested.current.has(key)) continue;
        requested.current.add(key);
        room.send("request_chunk", { cx, cy });
      }
    }
  }, [room, center]);

  // ---- reconcile with the server's view of where we are
  useEffect(() => {
    if (!room || !players) return;
    const server = players[room.sessionId];
    if (!server) return;
    const dist = Math.hypot(server.x - position.current.x, server.z - position.current.z);
    if (!syncedFromServer.current || dist > RECONCILE_DISTANCE) {
      position.current.set(server.x, heightAt(server.x, server.z), server.z);
      velocity.current.set(0, 0);
      lastSent.current = { x: server.x, z: server.z };
      syncedFromServer.current = true;
    }
  }, [room, players]);

  // ---- input
  useEffect(() => {
    const canvas = gl.domElement;
    const isLocked = () => document.pointerLockElement === canvas;

    function onKeyDown(e: KeyboardEvent) {
      keys.current.add(e.code);
      if (isLocked() && (e.code.startsWith("Arrow") || e.code === "Space")) e.preventDefault();
    }
    function onKeyUp(e: KeyboardEvent) {
      keys.current.delete(e.code);
    }
    function onBlur() {
      keys.current.clear();
    }
    function onMouseMove(e: MouseEvent) {
      if (!isLocked()) return;
      yaw.current -= e.movementX * MOUSE_SENSITIVITY;
      pitch.current = THREE.MathUtils.clamp(pitch.current + e.movementY * MOUSE_SENSITIVITY, PITCH_MIN, PITCH_MAX);
    }
    function onMouseDown(e: MouseEvent) {
      if (!isLocked()) {
        canvas.requestPointerLock();
        return;
      }
      if (e.button !== 0) return;
      interact();
    }
    function onLockChange() {
      hud.onLock(isLocked());
    }
    function interact() {
      const target = hoverRef.current;
      if (!room || !target) return;

      if (target.type === "property") {
        const p = target.property;
        if (!target.inRange) return hud.toast(`${p.name} - move closer`, "info");
        if (p.status === "sold") return hud.toast(p.ownerHandle ? `Owned by ${p.ownerHandle}` : "Already owned", "info");
        if (p.status === "coming_soon") return hud.toast(`${p.name} isn't on the market yet`, "info");
        // Buying goes through the existing market purchase flow (no new
        // wallet code here) in a new tab, opened on this exact property.
        document.exitPointerLock();
        window.open(
          `/market?zone=${encodeURIComponent(p.zone)}&property=${encodeURIComponent(p.id)}`,
          "_blank",
          "noopener",
        );
        return;
      }

      if (pending.current) return;
      if (!target.inRange) return hud.toast(`${ORE_LABEL[target.ore]} - move closer`, "info");
      pending.current = { depositId: target.id, kind: target.ore };
      room.send("dig_start", { depositId: target.id });
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mousedown", onMouseDown);
    document.addEventListener("pointerlockchange", onLockChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("pointerlockchange", onLockChange);
    };
  }, [gl, hud, room]);

  useEffect(
    () => () => {
      if (claimTimer.current !== null) window.clearTimeout(claimTimer.current);
    },
    [],
  );

  // ---- the frame
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05); // a tab coming back from the background shouldn't teleport us
    const k = keys.current;
    const { forward, right, pivot, desiredCam, raycaster, screenCenter } = SCRATCH;

    // Movement, relative to where the camera faces.
    forward.set(-Math.sin(yaw.current), 0, -Math.cos(yaw.current));
    right.set(Math.cos(yaw.current), 0, -Math.sin(yaw.current));
    const ahead = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    const side = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    let wishX = forward.x * ahead + right.x * side;
    let wishZ = forward.z * ahead + right.z * side;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0) {
      wishX = (wishX / wishLen) * WALK_SPEED;
      wishZ = (wishZ / wishLen) * WALK_SPEED;
    }
    const accel = 1 - Math.exp(-dt * ACCELERATION);
    velocity.current.x += (wishX - velocity.current.x) * accel;
    velocity.current.y += (wishZ - velocity.current.y) * accel;

    const pos = position.current;
    pos.x = THREE.MathUtils.clamp(pos.x + velocity.current.x * dt, 1, WORLD_SIZE - 1);
    pos.z = THREE.MathUtils.clamp(pos.z + velocity.current.y * dt, 1, WORLD_SIZE - 1);
    // Buildings are solid: push out of any footprint we've walked into.
    for (const o of obstacles) {
      const dx = pos.x - o.x;
      const dz = pos.z - o.z;
      const minDist = o.r + PLAYER_RADIUS;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;
      const dist = Math.sqrt(distSq) || 0.0001;
      pos.x = o.x + (dx / dist) * minDist;
      pos.z = o.z + (dz / dist) * minDist;
    }
    pos.y = heightAt(pos.x, pos.z);
    const moving = velocity.current.lengthSq() > 0.3;

    // Character faces the camera's direction while moving, shooter-style.
    if (moving) avatarYaw.current = lerpAngle(avatarYaw.current, yaw.current, 1 - Math.exp(-dt * 12));
    if (me.current) {
      me.current.position.copy(pos);
      me.current.rotation.y = avatarYaw.current;
      bob(me.current, moving, clock.elapsedTime);
    }

    // Network: a steady 15Hz, and only when we've actually moved.
    sendTimer.current += dt;
    if (room && sendTimer.current >= SEND_INTERVAL) {
      sendTimer.current = 0;
      if (Math.hypot(pos.x - lastSent.current.x, pos.z - lastSent.current.z) > 0.02) {
        room.send("move", { x: pos.x, z: pos.z });
        lastSent.current = { x: pos.x, z: pos.z };
      }
    }

    // Chunk ring + zone.
    const now = toChunk(pos.x, pos.z);
    if (now.cx !== center.cx || now.cy !== center.cy) setCenter(now);
    if (inWorldChunk(now.cx, now.cy)) {
      const zone = zoneAt(now.cx, now.cy);
      if (zone !== zoneRef.current) {
        zoneRef.current = zone;
        hud.onZone(zone);
      }
    }

    // Camera: orbit an over-the-shoulder pivot, never dipping under the
    // ground, smoothed so it reads as a camera rather than a snap.
    pivot.set(pos.x + right.x * SHOULDER_OFFSET, pos.y + PIVOT_HEIGHT, pos.z + right.z * SHOULDER_OFFSET);
    const horizontal = Math.cos(pitch.current) * CAM_DISTANCE;
    desiredCam.set(
      pivot.x - forward.x * horizontal,
      pivot.y + Math.sin(pitch.current) * CAM_DISTANCE,
      pivot.z - forward.z * horizontal,
    );
    const floor = heightAt(desiredCam.x, desiredCam.z) + 0.6;
    if (desiredCam.y < floor) desiredCam.y = floor;
    camera.position.lerp(desiredCam, 1 - Math.exp(-dt * 14));
    camera.lookAt(pivot);

    // Aim: the screen centre, because a pointer-locked click has no cursor.
    // Deposits and buildings in one cast, nearest hit wins - so a crystal in
    // front of a building is what you mine, not the building behind it.
    let hover: HoverInfo | null = null;
    const aimTargets = [depositRoot.current, buildingRoot.current].filter((g): g is THREE.Group => g !== null);
    if (aimTargets.length) {
      raycaster.setFromCamera(screenCenter, camera);
      raycaster.far = AIM_MAX_DISTANCE;
      for (const hit of raycaster.intersectObjects(aimTargets, true)) {
        let node: THREE.Object3D | null = hit.object;
        while (node && node.userData.depositId === undefined && node.userData.propertyId === undefined) {
          node = node.parent;
        }
        if (!node) continue;
        if (node.userData.depositId !== undefined) {
          const { depositId, kind, x, z } = node.userData as { depositId: string; kind: DepositKind; x: number; z: number };
          hover = { type: "deposit", id: depositId, ore: kind, inRange: Math.hypot(x - pos.x, z - pos.z) <= CLIENT_DIG_RANGE };
        } else {
          const property = propertiesById.get(node.userData.propertyId as string);
          if (!property) continue;
          const reach = FOOTPRINT_RADIUS[archetypeFor(property.type)] + PROPERTY_REACH;
          hover = {
            type: "property",
            id: property.id,
            property,
            inRange: Math.hypot(property.plotX - pos.x, property.plotZ - pos.z) <= reach,
          };
        }
        break;
      }
    }
    const prev = hoverRef.current;
    // Re-announce when the property data itself changes too (e.g. it just
    // sold), not only when the target or range changes.
    const changed =
      prev?.type !== hover?.type ||
      prev?.id !== hover?.id ||
      prev?.inRange !== hover?.inRange ||
      (prev?.type === "property" && hover?.type === "property" && prev.property !== hover.property);
    if (changed) {
      hoverRef.current = hover;
      hud.onHover(hover);
    }
  });

  const terrainChunks: Array<{ cx: number; cy: number }> = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) terrainChunks.push({ cx: center.cx + dx, cy: center.cy + dy });
  }
  const visibleDeposits = terrainChunks
    .map(({ cx, cy }) => chunks.get(`${cx}_${cy}`))
    .filter((c): c is GeneratedChunk => c !== undefined);
  const others = players && room ? Object.entries(players).filter(([id]) => id !== room.sessionId) : [];

  return (
    <SceneContents
      center={center}
      terrainChunks={terrainChunks}
      visibleDeposits={visibleDeposits}
      properties={properties}
      obstacles={obstacles}
      others={others}
      position={position}
      me={me}
      depositRoot={depositRoot}
      buildingRoot={buildingRoot}
    />
  );
}

/** What the scene draws. Split from Scene's logic so the building list is
 *  memoised on the chunk ring, not rebuilt on every server state patch. */
function SceneContents({
  center,
  terrainChunks,
  visibleDeposits,
  properties,
  obstacles,
  others,
  position,
  me,
  depositRoot,
  buildingRoot,
}: {
  center: { cx: number; cy: number };
  terrainChunks: Array<{ cx: number; cy: number }>;
  visibleDeposits: GeneratedChunk[];
  properties: WorldProperty[];
  obstacles: Array<{ x: number; z: number; r: number }>;
  others: Array<[string, { x: number; z: number }]>;
  position: RefObject<THREE.Vector3>;
  me: RefObject<THREE.Group | null>;
  depositRoot: RefObject<THREE.Group | null>;
  buildingRoot: RefObject<THREE.Group | null>;
}) {
  const nearbyProperties = useMemo(
    () =>
      properties.filter((p) => {
        const c = toChunk(p.plotX, p.plotZ);
        return Math.abs(c.cx - center.cx) <= 1 && Math.abs(c.cy - center.cy) <= 1;
      }),
    [properties, center.cx, center.cy],
  );

  return (
    <>
      <fog attach="fog" args={[SKY_HORIZON, FOG_NEAR, FOG_FAR]} />
      <hemisphereLight args={["#c9b8ff", "#3a2618", 0.9]} />
      <SunRig follow={position} />
      <SkyRig />

      {terrainChunks.map(({ cx, cy }) => (
        <group key={`${cx}_${cy}`}>
          <TerrainChunk cx={cx} cy={cy} />
          <RockField cx={cx} cy={cy} avoid={obstacles} />
        </group>
      ))}

      <group ref={depositRoot}>
        {visibleDeposits.map((c) => (
          <ChunkDeposits key={`${c.cx}_${c.cy}`} chunk={c} />
        ))}
      </group>

      <group ref={buildingRoot}>
        <Buildings properties={nearbyProperties} />
      </group>

      <Avatar ref={me} suit="#3ddc97" visor="#7ef0ff" />
      {others.map(([id, p]) => (
        <RemotePlayer key={id} x={p.x} z={p.z} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- HUD ---

function Shell() {
  const { room, error, isConnecting } = useRoom();
  const players = useRoomState((s) => s.players);
  const [locked, setLocked] = useState(false);
  const [zone, setZone] = useState<ZoneName | null>(null);
  const [banner, setBanner] = useState<ZoneName | null>(null);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [dig, setDig] = useState<DigInfo | null>(null);
  const [inventory, setInventory] = useState<Record<DepositKind, number>>({ gold: 0, diamond: 0, ruby: 0 });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const bannerTimer = useRef<number | null>(null);
  const toastId = useRef(0);
  const [touchOnly] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches &&
      !window.matchMedia("(pointer: fine)").matches,
  );

  const hud = useMemo<Hud>(
    () => ({
      onLock: setLocked,
      onZone(z) {
        setZone(z);
        setBanner(z);
        if (bannerTimer.current !== null) window.clearTimeout(bannerTimer.current);
        bannerTimer.current = window.setTimeout(() => setBanner(null), 2600);
      },
      onHover: setHover,
      onDig: setDig,
      onOre(kind, amount) {
        setInventory((prev) => ({ ...prev, [kind]: prev[kind] + amount }));
      },
      toast(text, tone = "info") {
        const id = ++toastId.current;
        setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
        window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 2400);
      },
    }),
    [],
  );

  if (error) {
    return (
      <FullscreenMessage>
        <div className="text-lg font-semibold text-bad">Couldn&apos;t reach the world server</div>
        <div className="mt-2 text-sm text-muted">
          {COLYSEUS_URL} - {error.message}. Is <code>npm run server:dev</code> running?
        </div>
      </FullscreenMessage>
    );
  }
  if (isConnecting || !room) {
    return (
      <FullscreenMessage>
        <div className="animate-pulse text-sm tracking-widest text-muted">ENTERING ASTROWORLD…</div>
      </FullscreenMessage>
    );
  }

  const online = players ? Object.keys(players).length : 0;

  return (
    <div className="fixed inset-0 z-40 select-none overflow-hidden bg-black text-white">
      <style>{`@keyframes dig-fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes banner-in { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }`}</style>

      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{ antialias: true }}
        camera={{ fov: 62, near: 0.1, far: 1500, position: [WORLD_SIZE / 2, 12, WORLD_SIZE / 2 + 10] }}
      >
        <Scene hud={hud} />
      </Canvas>

      {/* crosshair + aim prompt */}
      {locked && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div
            className={`h-3 w-3 rounded-full border-2 transition-all duration-150 ${
              hover?.inRange ? "scale-150 border-accent bg-accent/30" : hover ? "border-white/70" : "border-white/40"
            }`}
          />
          {hover?.type === "deposit" && (
            <div className="absolute left-1/2 top-6 -translate-x-1/2 whitespace-nowrap rounded bg-black/55 px-2 py-0.5 text-xs">
              {hover.inRange ? (
                <>
                  <span className="font-semibold" style={{ color: ORE_COLOR[hover.ore] }}>
                    {ORE_LABEL[hover.ore]}
                  </span>{" "}
                  · click to mine
                </>
              ) : (
                <span className="text-white/70">{ORE_LABEL[hover.ore]} · move closer</span>
              )}
            </div>
          )}
          {hover?.type === "property" && <PropertyCard property={hover.property} inRange={hover.inRange} />}
        </div>
      )}

      {/* zone entry banner */}
      {banner && (
        <div
          key={banner}
          className="pointer-events-none absolute left-1/2 top-[14%] -translate-x-1/2 text-center"
          style={{ animation: "banner-in 400ms ease-out" }}
        >
          <div className="text-[10px] uppercase tracking-[0.4em] text-white/60">Entering</div>
          <div className="text-3xl font-black tracking-wide drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)]">{banner}</div>
        </div>
      )}

      {/* top-left: where you are */}
      {zone && (
        <div className="absolute left-4 top-4 flex flex-col items-start gap-2">
          <div className="rounded-lg bg-black/45 px-3 py-1.5 text-sm font-semibold backdrop-blur">{zone}</div>
          <a
            href={`/market?zone=${encodeURIComponent(zone)}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-accent/90 px-3 py-1 text-xs font-semibold text-black hover:bg-accent"
          >
            Land for sale here ↗
          </a>
        </div>
      )}

      {/* top-right: haul + who's here */}
      <div className="pointer-events-none absolute right-4 top-4 flex flex-col items-end gap-2">
        <div className="flex gap-2">
          {(Object.keys(inventory) as DepositKind[]).map((kind) => (
            <div key={kind} className="flex items-center gap-1.5 rounded-lg bg-black/45 px-2.5 py-1 text-sm backdrop-blur">
              <span className="h-2.5 w-2.5 rotate-45" style={{ background: ORE_COLOR[kind] }} />
              <span className="tabular-nums">{inventory[kind]}</span>
            </div>
          ))}
        </div>
        <div className="text-xs text-white/60">{online} online</div>
      </div>

      {/* bottom: toasts + dig progress */}
      <div className="pointer-events-none absolute bottom-10 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-md px-3 py-1 text-sm font-semibold ${
              t.tone === "good" ? "bg-good/80 text-black" : t.tone === "bad" ? "bg-bad/80" : "bg-black/60"
            }`}
          >
            {t.text}
          </div>
        ))}
        {dig && (
          <div className="w-64">
            <div className="mb-1 text-center text-xs text-white/80">Mining {ORE_LABEL[dig.kind]}…</div>
            <div className="h-2 overflow-hidden rounded-full bg-white/15">
              <div
                key={dig.nonce}
                className="h-full origin-left rounded-full"
                style={{ background: ORE_COLOR[dig.kind], animation: `dig-fill ${dig.seconds}s linear forwards` }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute bottom-3 left-4 text-[11px] text-white/45">
        WASD move · Mouse look · Click to mine or buy · Esc release cursor
      </div>

      {/* not playing yet / paused */}
      {!locked && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/45 text-center">
          <div className="text-xs uppercase tracking-[0.4em] text-white/60">Astroworld</div>
          <div className="mt-1 text-3xl font-black">{touchOnly ? "Desktop only for now" : "Click to play"}</div>
          <div className="mt-3 text-sm text-white/70">
            {touchOnly
              ? "This needs a mouse and keyboard - mobile controls aren't built yet."
              : "WASD to move · mouse to look · click a crystal to mine it · walk up to a gold beacon to buy that land"}
          </div>
        </div>
      )}
    </div>
  );
}

function formatType(type: string) {
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** What you see when the crosshair rests on a building. */
function PropertyCard({ property: p, inRange }: { property: WorldProperty; inRange: boolean }) {
  const accentColor = ZONE_ACCENT[p.zone as ZoneName] ?? "#cccccc";
  let action: ReactNode;
  if (p.status === "sold") {
    action = <span className="text-white/80">Owned{p.ownerHandle ? ` by ${p.ownerHandle}` : ""}</span>;
  } else if (p.status === "coming_soon") {
    action = <span className="text-white/60">Not on the market yet</span>;
  } else if (inRange) {
    action = <span className="font-semibold text-accent">Click to buy</span>;
  } else {
    action = <span className="text-white/60">Move closer to buy</span>;
  }

  return (
    <div className="absolute left-1/2 top-7 w-60 -translate-x-1/2 rounded-lg border border-white/10 bg-black/70 p-3 text-xs backdrop-blur">
      <div className="text-[10px] uppercase tracking-[0.25em]" style={{ color: accentColor }}>
        {p.zone} · {formatType(p.type)}
      </div>
      <div className="mt-0.5 text-sm font-bold leading-tight">{p.name}</div>
      {p.status === "for_sale" && (
        <div className="mt-1 font-semibold tabular-nums text-[#ffcf4a]">{p.priceChimp.toLocaleString()} $CHIMP</div>
      )}
      <div className="mt-1.5">{action}</div>
    </div>
  );
}

function FullscreenMessage({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#0b0920] p-6 text-center">
      {children}
    </div>
  );
}

export function MiningWorld() {
  const client = useMemo(() => new Client(COLYSEUS_URL), []);
  // Explicit <State> pins the simplest joinOrCreate overload - without it,
  // TS tries the ServerRoomLike-typed overload first and fails.
  return (
    <RoomProvider connect={() => client.joinOrCreate<State>("mining", {}, MiningRoomState)}>
      <Shell />
    </RoomProvider>
  );
}
