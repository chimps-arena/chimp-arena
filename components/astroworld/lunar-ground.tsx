"use client";

import { Suspense, useEffect, useMemo } from "react";
import * as THREE from "three";
import { useTexture } from "@react-three/drei";
import { ModelErrorBoundary } from "./model-error-boundary";
import { quality } from "./quality";

/* ------------------------------ the scanned moon surface (High graphics) ------------------------------ */

/**
 * A scan of real moon dust, "Moon 02" from Poly Haven (CC0: free for any use), made into the
 * game's two pictures by scripts/make-ground-texture.mjs:
 *  - its light and dark, with no colour of its own. The game colours the ground itself (violet
 *    in the Core, red rock in the Belt...) and this is multiplied in. The picture averages half
 *    brightness, so whoever uses it doubles their own colour (REGOLITH_GAIN).
 *  - its bumps, so the ground catches the lamps the way rough ground does.
 *
 * High graphics only (half a megabyte to download, 11 MB on the graphics chip). Phones and Low
 * graphics keep the plain ground: nothing more to download, nothing more to hold.
 */
const SHADE = "/astroworld/ground/regolith.webp";
const BUMPS = "/astroworld/ground/regolith-normal.webp";
export const REGOLITH_GAIN = 2;

export const scannedSurroundings = () => quality().tier === "high";

/** Set once, before the pictures first go to the graphics chip (drei calls this as they arrive). */
function prepare(loaded: THREE.Texture | THREE.Texture[]) {
  const [shade, bumps] = loaded as THREE.Texture[];
  shade.colorSpace = THREE.SRGBColorSpace;
  for (const t of [shade, bumps]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    // Ground is seen at a shallow angle nearly all the time: without this it smears a few metres out.
    t.anisotropy = 4;
    t.needsUpdate = true;
  }
}

/** The scan: [light and dark, bumps]. For a surface whose UVs count in tiles (tileUVs). Suspends while it downloads. */
export function useRegolith(): [THREE.Texture, THREE.Texture] {
  const [shade, bumps] = useTexture([SHADE, BUMPS], prepare);
  return [shade, bumps];
}

/**
 * Makes a surface's UVs count in copies of the scan: `across` is the width its UVs spanned from
 * 0 to 1, `tile` how many metres one copy covers. Both ground surfaces then share one pair of
 * pictures (one copy on the graphics chip), each at its own size.
 */
export function tileUVs<G extends THREE.BufferGeometry>(geo: G, across: number, tile: number): G {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const k = across / tile;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
  return geo;
}

/** The Core's own ground colour (the plain tile below averages the same), doubled for the scan. */
const CORE_SCANNED = new THREE.Color("#403b43").multiplyScalar(REGOLITH_GAIN);
const CORE_TILE_M = 4;
/** The scan's bumps are those of fine dust; laid a few metres wide they need this much more height to read from a standing chimp's eye. */
export const REGOLITH_BUMP = new THREE.Vector2(1.6, 1.6);

function ScannedDisc({ radius }: { radius: number }) {
  const [shade, bumps] = useRegolith();
  const geo = useMemo(() => tileUVs(new THREE.CircleGeometry(radius, 96), radius * 2, CORE_TILE_M), [radius]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} geometry={geo}>
      <meshStandardMaterial map={shade} normalMap={bumps} normalScale={REGOLITH_BUMP} color={CORE_SCANNED} roughness={0.98} metalness={0} />
    </mesh>
  );
}

/* ------------------------------ the plain ground (phones, Low graphics, and while the scan loads) ------------------------------ */

// A seamless aggregate tile, repeated by world distance rather than disk size.
function surfaceTexture(radius: number) {
  const canvas = document.createElement("canvas");
  const size = canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const pixels = ctx.createImageData(size, size);
  const fade = (x: number) => x * x * (3 - 2 * x);
  const hash = (x: number, y: number) => {
    let n = Math.imul(x + 109, 374761393) ^ Math.imul(y + 73, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const noise = (x: number, y: number, n: number) => {
    const u = x * n / size, v = y * n / size;
    const i = Math.floor(u), j = Math.floor(v), a = fade(u - i), b = fade(v - j);
    const sample = (dx: number, dy: number) => hash((i + dx) % n + n, (j + dy) % n + n);
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(sample(0,0), sample(1,0), a), THREE.MathUtils.lerp(sample(0,1), sample(1,1), a), b);
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const grain = hash(x,y), shade = (noise(x,y,4)-.5)*16 + (noise(x,y,19)-.5)*10 + (grain-.5)*13 + (grain>.991 ? 9 : 0);
    const i = 4 * (y * size + x);
    pixels.data.set([64+shade,59+shade,67+shade,255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.setScalar(2 * radius / 9);
  tex.anisotropy = 4;
  return tex;
}

function PlainDisc({ radius }: { radius: number }) {
  const texture = useMemo(() => typeof document === "undefined" ? null : surfaceTexture(radius), [radius]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return <mesh rotation={[-Math.PI/2,0,0]}>
    <circleGeometry args={[radius,96]} />
    <meshStandardMaterial map={texture} color={texture ? "#ffffff" : "#403b43"} roughness={.98} metalness={0} />
  </mesh>;
}

/** The Core's ground: the scanned surface on High graphics, the plain tile otherwise (and if the scan fails to arrive). */
export function LunarGround({ radius }: { radius: number }) {
  const plain = <PlainDisc radius={radius} />;
  if (!scannedSurroundings()) return plain;
  return (
    <ModelErrorBoundary fallback={plain} what="ground pictures">
      <Suspense fallback={plain}>
        <ScannedDisc radius={radius} />
      </Suspense>
    </ModelErrorBoundary>
  );
}
