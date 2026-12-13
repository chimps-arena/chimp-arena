"use client";

/**
 * Combat effects and the rover model.
 *
 * Effects go through a tiny module-level event bus so anything (the local
 * shooter, network messages) can fire a tracer or a muzzle flash without
 * threading callbacks through the scene. The page is client-only, so one
 * shared bus per tab is exactly right.
 *
 * What a shot looks like:
 *  - a bright bolt that flies from the muzzle to where the shot ends, with a
 *    faint trail behind it, in the shooter's colour;
 *  - a star-shaped muzzle flash that lights the ground for a moment;
 *  - where it lands: sparks that fly off and fall, and a small puff. A hit on
 *    a player throws more, brighter sparks in the colour passed with the event.
 *
 * Everything is pooled and made once. Their shaders are compiled when the
 * scene mounts, so the first shot of a session doesn't freeze the page.
 */

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Vec3 } from "@chimp-arena/shared";

type FxEvent =
  | { kind: "tracer"; from: Vec3; to: Vec3; color: string }
  | { kind: "flash"; at: Vec3 }
  /** `color` marks a hit on a player (more, brighter sparks); `from` is where the shot came from. */
  | { kind: "impact"; at: Vec3; color?: string; from?: Vec3 };

type Listener = (e: FxEvent) => void;
const listeners = new Set<Listener>();

export const fx = {
  emit(e: FxEvent) {
    for (const l of listeners) l(e);
  },
  on(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

const BOLTS = 24;
const FLASHES = 6;
const PUFFS = 10;
const SPARKS = 192;
/** How fast the bolt flies, m/s: quick enough to feel instant, slow enough to see. */
const BOLT_SPEED = 260;
const BOLT_LENGTH = 7;
const TRAIL_LIFE = 0.14;
const FLASH_LIFE = 0.06;
const PUFF_LIFE = 0.32;
const SPARK_GRAVITY = 16;
const Y = new THREE.Vector3(0, 1, 0);
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const WHITE = new THREE.Color("#ffffff");
const DUST = new THREE.Color("#cdbfa8");
const HOT = new THREE.Color("#ffc46b");

interface Bolt {
  bolt: THREE.Mesh;
  trail: THREE.Mesh;
  from: THREE.Vector3;
  dir: THREE.Vector3;
  len: number;
  /** Metres the bolt's tail has travelled; negative while it is still leaving the barrel. */
  at: number;
  trailLife: number;
}
interface Fade {
  sprite: THREE.Sprite;
  life: number;
  max: number;
  from: number;
  to: number;
  peak: number;
}
interface Sparks {
  mesh: THREE.InstancedMesh;
  pos: Float32Array;
  vel: Float32Array;
  life: Float32Array;
  max: Float32Array;
  next: number;
  alive: number;
}
interface Pools {
  bolts: Bolt[];
  flashes: Fade[];
  puffs: Fade[];
  sparks: Sparks;
  nextBolt: number;
  nextFlash: number;
  nextPuff: number;
}

/** A soft round glow, or a four-point star for the muzzle flash. */
function glowTexture(star: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(star ? 0.18 : 0.35, "rgba(255,255,255,0.55)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  if (star) {
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 4; i++) {
      g.save();
      g.translate(64, 64);
      g.rotate((i * Math.PI) / 4);
      const long = i % 2 === 0 ? 62 : 40;
      const beam = g.createLinearGradient(-long, 0, long, 0);
      beam.addColorStop(0, "rgba(255,255,255,0)");
      beam.addColorStop(0.5, "rgba(255,255,255,0.95)");
      beam.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = beam;
      g.beginPath();
      g.ellipse(0, 0, long, 5, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const glowMaterial = (color: THREE.ColorRepresentation) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });

function buildPools(g: THREE.Group, star: THREE.Texture, soft: THREE.Texture): Pools {
  const bolts: Bolt[] = [];
  for (let i = 0; i < BOLTS; i++) {
    const bolt = new THREE.Mesh(unitCyl, glowMaterial("#ffffff"));
    const trail = new THREE.Mesh(unitCyl, glowMaterial("#ffffff"));
    bolt.visible = trail.visible = false;
    bolt.frustumCulled = trail.frustumCulled = false;
    g.add(bolt, trail);
    bolts.push({ bolt, trail, from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, at: 0, trailLife: 0 });
  }
  const fades = (n: number, map: THREE.Texture, additive: boolean): Fade[] =>
    Array.from({ length: n }, () => {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, fog: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }),
      );
      sprite.visible = false;
      g.add(sprite);
      return { sprite, life: 0, max: 1, from: 1, to: 1, peak: 1 };
    });
  const mesh = new THREE.InstancedMesh(unitBox, glowMaterial("#ffffff"), SPARKS);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const none = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < SPARKS; i++) {
    mesh.setMatrixAt(i, none);
    mesh.setColorAt(i, WHITE);
  }
  g.add(mesh);
  return {
    bolts,
    flashes: fades(FLASHES, star, true),
    puffs: fades(PUFFS, soft, false),
    sparks: { mesh, pos: new Float32Array(SPARKS * 3), vel: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), max: new Float32Array(SPARKS), next: 0, alive: 0 },
    nextBolt: 0,
    nextFlash: 0,
    nextPuff: 0,
  };
}

const tA = new THREE.Vector3();
const tB = new THREE.Vector3();
const tQ = new THREE.Quaternion();
const tS = new THREE.Vector3();
const tM = new THREE.Matrix4();
const tC = new THREE.Color();

function startFade(f: Fade, at: Vec3, life: number, from: number, to: number, peak: number, color: THREE.Color) {
  f.sprite.position.set(at.x, at.y, at.z);
  f.sprite.scale.setScalar(from);
  f.sprite.material.color.copy(color);
  f.sprite.material.opacity = peak;
  f.sprite.material.rotation = Math.random() * Math.PI * 2;
  f.life = f.max = life;
  f.from = from;
  f.to = to;
  f.peak = peak;
  f.sprite.visible = true;
}

/** Throw `n` sparks from a point, in a cone around `back` (the way the shot came from). */
function throwSparks(s: Sparks, at: Vec3, back: THREE.Vector3, n: number, speed: number, color: THREE.Color) {
  for (let k = 0; k < n; k++) {
    const i = s.next;
    s.next = (s.next + 1) % SPARKS;
    const v = speed * (0.35 + Math.random() * 0.65);
    tA.set(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize().addScaledVector(back, 0.7).normalize();
    s.pos[i * 3] = at.x;
    s.pos[i * 3 + 1] = at.y;
    s.pos[i * 3 + 2] = at.z;
    s.vel[i * 3] = tA.x * v;
    s.vel[i * 3 + 1] = tA.y * v + 1.5;
    s.vel[i * 3 + 2] = tA.z * v;
    s.life[i] = s.max[i] = 0.22 + Math.random() * 0.3;
    s.mesh.setColorAt(i, tC.copy(color).lerp(WHITE, Math.random() * 0.5));
  }
  if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
  s.alive = Math.max(s.alive, 0.6);
}

function onEvent(p: Pools, e: FxEvent, light: THREE.PointLight | null, lightLife: { current: number }) {
  if (e.kind === "tracer") {
    const b = p.bolts[p.nextBolt++ % BOLTS];
    b.from.set(e.from.x, e.from.y, e.from.z);
    b.dir.set(e.to.x - e.from.x, e.to.y - e.from.y, e.to.z - e.from.z);
    b.len = b.dir.length();
    if (b.len < 0.1) return;
    b.dir.multiplyScalar(1 / b.len);
    b.at = -BOLT_LENGTH * 0.4;
    b.trailLife = TRAIL_LIFE;
    tC.set(e.color);
    (b.bolt.material as THREE.MeshBasicMaterial).color.copy(tC).lerp(WHITE, 0.55);
    (b.trail.material as THREE.MeshBasicMaterial).color.copy(tC);
    tQ.setFromUnitVectors(Y, b.dir);
    b.bolt.quaternion.copy(tQ);
    b.trail.quaternion.copy(tQ);
    b.bolt.visible = b.trail.visible = true;
  } else if (e.kind === "flash") {
    startFade(p.flashes[p.nextFlash++ % FLASHES], e.at, FLASH_LIFE, 0.5, 0.95, 1, HOT);
    if (light) {
      light.position.set(e.at.x, e.at.y, e.at.z);
      lightLife.current = FLASH_LIFE * 1.6;
    }
  } else {
    const hit = !!e.color;
    tB.set(0, 1, 0);
    if (e.from) tB.set(e.from.x - e.at.x, e.from.y - e.at.y, e.from.z - e.at.z).normalize();
    const color = hit ? tC.set(e.color!).clone() : HOT;
    throwSparks(p.sparks, e.at, tB, hit ? 14 : 8, hit ? 7.5 : 5.5, color);
    startFade(p.puffs[p.nextPuff++ % PUFFS], e.at, PUFF_LIFE, hit ? 0.35 : 0.22, hit ? 1.1 : 0.85, hit ? 0.9 : 0.55, hit ? color : DUST);
  }
}

function tickBolts(bolts: Bolt[], dt: number) {
  for (const b of bolts) {
    if (!b.trail.visible) continue;
    if (b.bolt.visible) {
      b.at += BOLT_SPEED * dt;
      const tail = Math.max(0, b.at);
      const head = Math.min(b.len, b.at + BOLT_LENGTH);
      if (tail >= b.len) b.bolt.visible = false;
      else {
        b.bolt.position.copy(b.from).addScaledVector(b.dir, (tail + head) / 2);
        b.bolt.scale.set(0.035, Math.max(0.05, head - tail), 0.035);
      }
      // The trail reaches from the muzzle to the bolt's head.
      b.trail.position.copy(b.from).addScaledVector(b.dir, head / 2);
      b.trail.scale.set(0.012, Math.max(0.05, head), 0.012);
    } else {
      b.trailLife -= dt;
      if (b.trailLife <= 0) b.trail.visible = false;
    }
    (b.trail.material as THREE.MeshBasicMaterial).opacity = 0.4 * Math.max(0, b.trailLife / TRAIL_LIFE);
  }
}

function tickFades(list: Fade[], dt: number) {
  for (const f of list) {
    if (!f.sprite.visible) continue;
    f.life -= dt;
    if (f.life <= 0) {
      f.sprite.visible = false;
      continue;
    }
    const k = f.life / f.max;
    f.sprite.scale.setScalar(f.to + (f.from - f.to) * k);
    f.sprite.material.opacity = f.peak * k;
  }
}

function tickSparks(s: Sparks, dt: number) {
  if (s.alive <= 0) return;
  s.alive -= dt;
  for (let i = 0; i < SPARKS; i++) {
    if (s.life[i] <= 0) continue;
    s.life[i] -= dt;
    if (s.life[i] <= 0) {
      tM.makeScale(0, 0, 0);
      s.mesh.setMatrixAt(i, tM);
      continue;
    }
    const o = i * 3;
    s.vel[o + 1] -= SPARK_GRAVITY * dt;
    s.pos[o] += s.vel[o] * dt;
    s.pos[o + 1] += s.vel[o + 1] * dt;
    s.pos[o + 2] += s.vel[o + 2] * dt;
    tA.set(s.vel[o], s.vel[o + 1], s.vel[o + 2]);
    const v = tA.length() || 1;
    tQ.setFromUnitVectors(Y, tA.multiplyScalar(1 / v));
    const k = s.life[i] / s.max[i];
    tS.set(0.02 * k, Math.min(0.32, 0.05 + v * 0.03), 0.02 * k);
    tB.set(s.pos[o], s.pos[o + 1], s.pos[o + 2]);
    s.mesh.setMatrixAt(i, tM.compose(tB, tQ, tS));
  }
  s.mesh.instanceMatrix.needsUpdate = true;
}

/** Renders pooled bolts, muzzle flashes, sparks and puffs. Mount once in the Canvas. */
export function Effects() {
  const group = useRef<THREE.Group>(null);
  const pools = useRef<Pools | null>(null);
  const flashLight = useRef<THREE.PointLight>(null);
  const flashLife = useRef(0);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    const g = group.current;
    if (!g) return;
    const star = glowTexture(true);
    const soft = glowTexture(false);
    const p = buildPools(g, star, soft);
    pools.current = p;

    // Compile every effect's shader now, while the world is still loading, so
    // the first shot fired doesn't stall the game.
    const pooled = [...p.bolts.flatMap((b) => [b.bolt, b.trail]), ...p.flashes.map((f) => f.sprite), ...p.puffs.map((f) => f.sprite)];
    for (const o of pooled) o.visible = true;
    try {
      void gl.compileAsync(g, camera, scene).catch(() => undefined);
    } catch {
      /* older three: compiles on first use instead */
    }
    for (const o of pooled) o.visible = false;

    const off = fx.on((e) => onEvent(p, e, flashLight.current, flashLife));
    return () => {
      off();
      pools.current = null;
      for (const o of [...pooled, p.sparks.mesh]) {
        g.remove(o);
        ((o as THREE.Mesh).material as THREE.Material).dispose();
      }
      p.sparks.mesh.dispose();
      star.dispose();
      soft.dispose();
    };
  }, [gl, scene, camera]);

  useFrame((_, rawDt) => {
    const p = pools.current;
    if (!p) return;
    const dt = Math.min(rawDt, 0.05);
    tickBolts(p.bolts, dt);
    tickFades(p.flashes, dt);
    tickFades(p.puffs, dt);
    tickSparks(p.sparks, dt);
    flashLife.current = Math.max(0, flashLife.current - dt);
    if (flashLight.current) flashLight.current.intensity = 34 * (flashLife.current / (FLASH_LIFE * 1.6));
  });

  return (
    <group ref={group}>
      {/* keepLight: Low graphics switches decorative point lights off, not this one (shader-gate.tsx) */}
      <pointLight ref={flashLight} color="#ffd27a" intensity={0} distance={9} userData={{ keepLight: true }} />
    </group>
  );
}

/* ------------------------------- rover ------------------------------- */

const WHEEL_Z = [-1.15, 0, 1.15];

/** The 6x6 Astrorover, striped in its driver's NFT colours. */
export function RoverModel({ color, accent = "#f5b301" }: { color: string; accent?: string }) {
  return (
    <group>
      <mesh position={[0, 0.95, 0]}>
        <boxGeometry args={[2.1, 0.8, 3.6]} />
        <meshStandardMaterial color="#e8e6ef" metalness={0.6} roughness={0.3} />
      </mesh>
      {/* open cockpit tub and roll cage, so the driver shows */}
      <mesh position={[0, 1.4, -0.2]}>
        <boxGeometry args={[1.8, 0.12, 2]} />
        <meshStandardMaterial color="#1a1726" metalness={0.8} roughness={0.2} />
      </mesh>
      {[-0.85, 0.85].map((x) => (
        <mesh key={x} position={[x, 2.1, -0.4]}>
          <boxGeometry args={[0.08, 1.3, 0.08]} />
          <meshStandardMaterial color="#1a1726" metalness={0.8} />
        </mesh>
      ))}
      <mesh position={[0, 2.75, -0.4]}>
        <boxGeometry args={[1.78, 0.08, 0.08]} />
        <meshStandardMaterial color="#1a1726" metalness={0.8} />
      </mesh>
      {[-1.06, 1.06].map((x) => (
        <mesh key={x} position={[x, 0.95, 0]}>
          <boxGeometry args={[0.02, 0.14, 3.2]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      ))}
      {[-0.7, 0.7].map((x) => (
        <mesh key={x} position={[x, 1.05, 1.81]}>
          <boxGeometry args={[0.4, 0.14, 0.02]} />
          <meshBasicMaterial color={accent} toneMapped={false} />
        </mesh>
      ))}
      {WHEEL_Z.flatMap((z) =>
        [-1.15, 1.15].map((x) => (
          <mesh key={`${x}${z}`} position={[x, 0.5, z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.5, 0.5, 0.42, 16]} />
            <meshStandardMaterial color="#141218" roughness={0.9} />
          </mesh>
        )),
      )}
    </group>
  );
}
