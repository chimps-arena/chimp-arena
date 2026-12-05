"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";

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

export function LunarGround({ radius }: { radius: number }) {
  const texture = useMemo(() => typeof document === "undefined" ? null : surfaceTexture(radius), [radius]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return <mesh rotation={[-Math.PI/2,0,0]}>
    <circleGeometry args={[radius,96]} />
    <meshStandardMaterial map={texture} color={texture ? "#ffffff" : "#403b43"} roughness={.98} metalness={0} />
  </mesh>;
}
