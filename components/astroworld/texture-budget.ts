"use client";

/**
 * Texture budget: on Low graphics, model textures are shrunk as they load.
 *
 * The models are small files (the whole world is ~60 MB) because their
 * pictures are compressed. A graphics chip cannot use them that way: each one
 * is unpacked to 4 bytes a pixel, plus a third for the smaller copies it keeps
 * for distance. A 1024 x 1024 picture is 5.3 MB of graphics memory, most
 * models carry two or three, and the browser holds its own unpacked copy on
 * top. The open world comes to ~800 MB, and a phone browser closes a page
 * long before that: the game simply vanished while loading.
 *
 * So on Low (quality.ts `textureMax`), every model that loads has its
 * pictures shrunk before the game ever sees it:
 *  - the ones Low actually draws (colour, glow, cut-out) to `textureMax`,
 *  - the surface-detail ones (bumps, shine) to half that. Low's light
 *    materials never draw them (low-materials.ts), so they never reach the
 *    graphics chip; they are kept, small, so a switch to High in the same
 *    visit still has something to show. Full detail returns on the next visit.
 *
 * A 512 picture is a quarter of the memory of a 1024 one, and on a phone
 * screen nobody can tell them apart.
 *
 * It hooks into the model loader's own "after the file is read" step, so it
 * covers every model the same way. Use it by passing `leanTextures` as the
 * last argument wherever a model is loaded:
 *
 *     useGLTF(url, false, true, leanTextures)
 *
 * If shrinking a picture fails for any reason, that picture stays as it was:
 * a model never fails to load because of this.
 *
 * Shrinking on the device saves memory, not download: the full-size pictures
 * still have to arrive first. So every model also has a phone-sized copy in a
 * "lite" folder beside it (scripts/make-lite-models.mjs: the colour picture
 * only, already at 512 px, about a third of the file), and on Low the game
 * asks for that one. Wrap the address wherever a model is loaded:
 *
 *     useGLTF(modelFile(url), false, true, leanTextures)
 */
import type * as THREE from "three";
import type { GLTF, GLTFLoader } from "three-stdlib";
import liteModels from "./lite-models.json";
import { noteModel } from "./load-report";
import { quality } from "./quality";

const LITE = new Set<string>(liteModels);
const picked = new Map<string, string>();

/**
 * The file to load for a model: on Low graphics its phone-sized copy, when the list
 * (lite-models.json) says there is one; otherwise the model itself. The first answer for a
 * model stands for the whole visit, so a change of graphics mid-game never makes something
 * already on screen download again.
 *
 * The same goes for the pictures the world hangs on its own (a kiosk's cover, a diner's
 * windows): the script makes copies of those too, and `pictureFile` picks them.
 */
export function modelFile(url: string): string {
  let file = picked.get(url);
  if (!file) {
    file = quality().textureMax > 0 && LITE.has(url) ? url.replace(/\/([^/]+)$/, "/lite/$1") : url;
    picked.set(url, file);
  }
  return file;
}

/** `modelFile`, for a picture loaded on its own: `new THREE.TextureLoader().loadAsync(pictureFile(url)).then(leanPicture)`. */
export const pictureFile = modelFile;

/** The pictures Low's materials draw (see lambertFor in low-materials.ts). */
const DRAWN = ["map", "emissiveMap", "alphaMap"] as const;
/** The rest of what a model's material can carry. */
const DETAIL = [
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "aoMap",
  "bumpMap",
  "displacementMap",
  "lightMap",
  "clearcoatMap",
  "clearcoatNormalMap",
  "clearcoatRoughnessMap",
  "sheenColorMap",
  "sheenRoughnessMap",
  "transmissionMap",
  "thicknessMap",
  "specularIntensityMap",
  "specularColorMap",
  "iridescenceMap",
  "iridescenceThicknessMap",
  "anisotropyMap",
] as const;

type Picture = ImageBitmap | HTMLImageElement;
type Source = THREE.Texture["source"];

const isBitmap = (p: unknown): p is ImageBitmap => typeof ImageBitmap !== "undefined" && p instanceof ImageBitmap;
const isImage = (p: unknown): p is HTMLImageElement => typeof HTMLImageElement !== "undefined" && p instanceof HTMLImageElement;

/** One at a time: unpacking several full-size pictures at once is the very spike this file exists to avoid. */
let line: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = line.then(job, job);
  line = next.catch(() => {});
  return next;
}

/** A smaller copy of a decoded bitmap (Chrome, Android, Firefox). */
async function smallerBitmap(big: ImageBitmap, w: number, h: number): Promise<ImageBitmap | null> {
  // The same two settings the model loader decodes with, so colours and edges match.
  const small = await createImageBitmap(big, { resizeWidth: w, resizeHeight: h, resizeQuality: "medium", premultiplyAlpha: "none", colorSpaceConversion: "none" });
  if (small.width !== w || small.height !== h) {
    // A browser that ignored the size: no saving, keep the original.
    small.close();
    return null;
  }
  return small;
}

/**
 * A smaller copy of an <img> (Safari and every iPhone browser, where the model
 * loader uses plain images). Drawn small, then turned back into a plain image:
 * the same kind of thing the loader made, so it is drawn the same way, and the
 * drawing surface is given back at once (iPhones cap how many a page may hold).
 */
async function smallerImage(big: HTMLImageElement, w: number, h: number): Promise<HTMLImageElement | null> {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(big, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  canvas.width = canvas.height = 0;
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  try {
    const small = new Image();
    await new Promise<void>((done, fail) => {
      small.onload = () => done();
      small.onerror = () => fail(new Error("shrunk picture did not load"));
      small.src = url;
    });
    return small;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function shrink(source: Source, max: number): Promise<void> {
  const big = source.data as unknown;
  if (!isBitmap(big) && !isImage(big)) return;
  const width = isImage(big) ? big.naturalWidth : big.width;
  const height = isImage(big) ? big.naturalHeight : big.height;
  const longest = Math.max(width, height);
  if (!longest || longest <= max) return;
  const k = max / longest;
  const w = Math.max(1, Math.round(width * k));
  const h = Math.max(1, Math.round(height * k));
  const small: Picture | null = isBitmap(big) ? await smallerBitmap(big, w, h) : await smallerImage(big, w, h);
  if (!small) return;
  source.data = small;
  source.needsUpdate = true;
  // Give the full-size copy back now, not whenever the browser next tidies up.
  if (isBitmap(big)) big.close();
  else big.removeAttribute("src");
}

async function slim(gltf: GLTF, max: number): Promise<void> {
  // Each picture once, at the larger of the sizes it is wanted at.
  const want = new Map<Source, number>();
  const seen = new Set<THREE.Material>();
  for (const scene of gltf.scenes) {
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        const slots = mat as unknown as Record<string, THREE.Texture | null | undefined>;
        for (const key of DRAWN) {
          const t = slots[key];
          if (t?.isTexture) want.set(t.source, max);
        }
        for (const key of DETAIL) {
          const t = slots[key];
          if (t?.isTexture && !want.has(t.source)) want.set(t.source, Math.max(64, max / 2));
        }
      }
    });
  }
  for (const [source, size] of want) {
    try {
      await inTurn(() => shrink(source, size));
    } catch {
      /* this picture stays full size */
    }
  }
}

function budget() {
  return {
    name: "AW_texture_budget",
    afterRoot(gltf: GLTF): Promise<void> | null {
      noteModel();
      const max = quality().textureMax;
      return max > 0 ? slim(gltf, max).catch(() => {}) : null;
    },
  };
}

/**
 * The same diet for a picture loaded on its own (a billboard's art, not part of a model):
 *
 *     new THREE.TextureLoader().loadAsync(url).then(leanPicture)
 */
export async function leanPicture<T extends THREE.Texture>(texture: T): Promise<T> {
  const max = quality().textureMax;
  if (max > 0) {
    try {
      await inTurn(() => shrink(texture.source, max));
    } catch {
      /* this picture stays full size */
    }
  }
  return texture;
}

/** Pass as the last argument of useGLTF / useGLTF.preload. */
export function leanTextures(loader: GLTFLoader): void {
  // register() keeps one copy however often this is called.
  loader.register(budget as unknown as Parameters<GLTFLoader["register"]>[0]);
}
