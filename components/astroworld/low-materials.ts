/**
 * Low graphics: lighter materials.
 *
 * PBR materials (MeshStandardMaterial / MeshPhysicalMaterial) have the
 * biggest shaders in the game, and every combination of maps they use is its
 * own program: the world needs ~45 of them. On weak GPUs each one takes up to
 * a couple of seconds to compile and the browser's GPU process does them one
 * at a time, which is the long freeze while the world loads.
 *
 * On Low, each PBR material is swapped for a MeshLambertMaterial with the same
 * colour, texture, glow and transparency (no metal shine, no bump maps). It
 * compiles several times faster, draws faster, and the fewer maps also means
 * fewer distinct programs. Switching back to High restores the originals.
 *
 * Opt-out: materials with a custom onBeforeCompile (shader patches) or
 * userData.keepMaterial are left alone. Colour / glow / opacity changes made
 * by game code to the original (blinking lamps, pulsing neon) are copied over
 * a few times a second by syncLowMaterials.
 */
import * as THREE from "three";

type Pbr = THREE.MeshStandardMaterial;

const toLow = new WeakMap<THREE.Material, THREE.MeshLambertMaterial>();
const toHigh = new WeakMap<THREE.Material, THREE.Material>();
/** Live pairs, for syncing animated values. */
const pairs = new Set<[Pbr, THREE.MeshLambertMaterial]>();

const baseOnBeforeCompile = THREE.Material.prototype.onBeforeCompile;

function swappable(m: THREE.Material): m is Pbr {
  const p = m as Pbr;
  return !!p.isMeshStandardMaterial && m.onBeforeCompile === baseOnBeforeCompile && !m.userData.keepMaterial;
}

function lambertFor(m: Pbr): THREE.MeshLambertMaterial {
  let l = toLow.get(m);
  if (l) return l;
  l = new THREE.MeshLambertMaterial({
    name: m.name,
    color: m.color,
    map: m.map,
    emissive: m.emissive,
    emissiveMap: m.emissiveMap,
    emissiveIntensity: m.emissiveIntensity,
    alphaMap: m.alphaMap,
    transparent: m.transparent,
    opacity: m.opacity,
    alphaTest: m.alphaTest,
    side: m.side,
    vertexColors: m.vertexColors,
    flatShading: m.flatShading,
    fog: m.fog,
    depthWrite: m.depthWrite,
    depthTest: m.depthTest,
    blending: m.blending,
    toneMapped: m.toneMapped,
    visible: m.visible,
    polygonOffset: m.polygonOffset,
    polygonOffsetFactor: m.polygonOffsetFactor,
    polygonOffsetUnits: m.polygonOffsetUnits,
    colorWrite: m.colorWrite,
  });
  l.userData = m.userData;
  toLow.set(m, l);
  toHigh.set(l, m);
  const pair: [Pbr, THREE.MeshLambertMaterial] = [m, l];
  pairs.add(pair);
  m.addEventListener("dispose", () => {
    pairs.delete(pair);
    l.dispose();
  });
  return l;
}

/** Swap one object's materials to match the tier. Returns true if anything changed. */
export function applyTier(o: THREE.Mesh | THREE.Points | THREE.Line | THREE.Sprite, low: boolean): boolean {
  if (!(o as THREE.Mesh).isMesh) return false;
  const mesh = o as THREE.Mesh;
  const swap = (m: THREE.Material): THREE.Material => (low ? (swappable(m) ? lambertFor(m) : m) : (toHigh.get(m) ?? m));
  if (Array.isArray(mesh.material)) {
    const next = mesh.material.map(swap);
    if (next.every((m, i) => m === (mesh.material as THREE.Material[])[i])) return false;
    mesh.material = next;
    return true;
  }
  const next = swap(mesh.material);
  if (next === mesh.material) return false;
  mesh.material = next;
  return true;
}

/** Copy the values game code animates from each original to its stand-in. */
export function syncLowMaterials() {
  for (const [m, l] of pairs) {
    if (l.color !== m.color) l.color.copy(m.color);
    if (l.emissive !== m.emissive) l.emissive.copy(m.emissive);
    l.emissiveIntensity = m.emissiveIntensity;
    l.opacity = m.opacity;
    l.visible = m.visible;
    if (l.map !== m.map) {
      l.map = m.map;
      l.needsUpdate = true;
    }
  }
}
