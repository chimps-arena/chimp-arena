"use client";

/**
 * Astro-News: the in-world newspaper. A kiosk in the Core with a big screen
 * looping the latest Breaking News clip and the current issue's cover;
 * press E there to read the whole issue page by page.
 *
 * Content is data: public/astroworld/news/index.json lists the issue's
 * pages and the clip. No index (or a broken one) means no kiosk, so an issue
 * can be pulled by deleting that one file.
 */

import { useEffect, useMemo, useState } from "react";
import { Html } from "./drei-html";
import { useTouchMode } from "./input-mode";
import * as THREE from "three";
import { DISTRICTS, LOT_SPACING } from "@chimp-arena/shared";
import { endTalk, registerInteractable, type NpcSpec } from "./npcs";
import { Nearby } from "./nearby";
import { quality } from "./quality";
import { useSceneCalm } from "./scene-ready";
import { leanPicture, pictureFile } from "./texture-budget";

const NEWS_DIR = "/astroworld/news/";

export interface NewsIndex {
  issue: string;
  date: string;
  pages: { file: string; title: string }[];
  breaking?: { video: string; poster?: string; headline: string };
}

export async function fetchNews(): Promise<NewsIndex | null> {
  try {
    const res = await fetch(`${NEWS_DIR}index.json`, { cache: "no-store" });
    if (!res.ok) return null;
    const j = (await res.json()) as NewsIndex;
    return Array.isArray(j.pages) && j.pages.length > 0 ? j : null;
  } catch {
    return null;
  }
}

export interface NewsSpot {
  key: string;
  x: number;
  z: number;
  /** Facing of the screen (radians, Y axis). */
  ry: number;
}

/**
 * Newsstands: two in the Core (by the Rover Showroom, and on the way to
 * Astroburger), and one at the entrance of each district, beside the road,
 * facing travellers arriving from the Core.
 */
const DISTRICT_HALF = LOT_SPACING * 3.6;
export const NEWS_SPOTS: NewsSpot[] = [
  { key: "news-core", x: -26, z: -14, ry: Math.PI / 8 },
  { key: "news-core-south", x: 22, z: -46, ry: -0.4 },
  ...DISTRICTS.map((d) => {
    const len = Math.hypot(d.x, d.z);
    const ux = d.x / len;
    const uz = d.z / len;
    const back = len - DISTRICT_HALF - 14;
    return { key: `news-${d.zone}`, x: ux * back + uz * 14, z: uz * back - ux * 14, ry: Math.atan2(-ux, -uz) };
  }),
];


const kioskSpec = (spot: NewsSpot): NpcSpec => ({
  key: spot.key,
  characterId: "",
  role: "Astro-News · the official galactic news network",
  title: "Astro-News",
  kind: "news",
  range: 6,
  route: { kind: "post", at: [spot.x, spot.z], face: spot.ry },
  speed: 0,
  phase: 0,
});

const frameMat = new THREE.MeshStandardMaterial({ color: "#2a2638", metalness: 0.7, roughness: 0.3 });
const box = new THREE.BoxGeometry(1, 1, 1);

/**
 * One shared video per clip, however many newsstands show it: a single
 * decoder, every screen in sync. Released when the last screen unmounts.
 */
const sharedVideos = new Map<string, { tex: THREE.VideoTexture; video: HTMLVideoElement; ready: Promise<void>; users: number }>();

function acquireVideo(src: string) {
  let entry = sharedVideos.get(src);
  if (!entry) {
    const v = document.createElement("video");
    v.src = src;
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.crossOrigin = "anonymous";
    const tex = new THREE.VideoTexture(v);
    tex.colorSpace = THREE.SRGBColorSpace;
    const ready = new Promise<void>((resolve) => {
      v.addEventListener(
        "loadeddata",
        () => {
          void v.play().catch(() => {});
          resolve();
        },
        { once: true },
      );
    });
    v.load();
    entry = { tex, video: v, ready, users: 0 };
    sharedVideos.set(src, entry);
  }
  entry.users++;
  return entry;
}

function releaseVideo(src: string) {
  const entry = sharedVideos.get(src);
  if (!entry || --entry.users > 0) return;
  entry.video.pause();
  entry.video.removeAttribute("src");
  entry.video.load();
  entry.tex.dispose();
  sharedVideos.delete(src);
}

function useVideoTexture(src: string | undefined) {
  const [tex, setTex] = useState<THREE.VideoTexture | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    const entry = acquireVideo(src);
    void entry.ready.then(() => {
      if (live) setTex(entry.tex);
    });
    return () => {
      live = false;
      releaseVideo(src);
    };
  }, [src]);
  return tex;
}

/**
 * One picture per file, however many newsstands show it (five do): one download and one copy
 * in graphics memory, kept for the visit like the art on the buildings. Each stand used to load
 * its own, and at full size five covers were 40 MB of graphics memory.
 */
const sharedPictures = new Map<string, Promise<THREE.Texture>>();
function sharedPicture(src: string): Promise<THREE.Texture> {
  let p = sharedPictures.get(src);
  if (!p) {
    // On Low graphics: the phone-sized copy, or shrunk here if there is none (texture-budget.ts).
    // (The reader that opens on E shows the pages themselves, full size.)
    p = new THREE.TextureLoader()
      .loadAsync(pictureFile(src))
      .then(leanPicture)
      .then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      });
    // A failed download is forgotten, so the next stand to ask tries again.
    p.catch(() => sharedPictures.delete(src));
    sharedPictures.set(src, p);
  }
  return p;
}

function useImageTexture(src: string | undefined) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    sharedPicture(src)
      .then((t) => {
        if (live) setTex(t);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [src]);
  return tex;
}

/** On Low graphics (phones), how close a stand must be for its clip to play. */
const CLIP_RANGE = 45;

/** The breaking-news screen: a clip, a still, or dark. */
function Screen({ map }: { map: THREE.Texture | null }) {
  return (
    <mesh position={[0, 3.3, -0.55]}>
      <planeGeometry args={[3.2, 3.2]} />
      {/* keyed: a material with a picture and one without are different shaders */}
      {map ? <meshBasicMaterial key={map.uuid} map={map} toneMapped={false} /> : <meshBasicMaterial key="blank" color="#120c2a" />}
    </mesh>
  );
}

/**
 * The screen with the clip playing; `still` until the clip is ready.
 *
 * `patient` (Low graphics): the clip is 2 MB, a quarter of everything else a phone downloads
 * to arrive in the Core, and the player lands right beside a stand. So there it only starts
 * once the place has arrived and been quiet for a moment, and the screen shows the still till then.
 */
function ClipScreen({ src, still, patient }: { src: string; still: THREE.Texture | null; patient: boolean }) {
  const calm = useSceneCalm(2500, patient);
  const video = useVideoTexture(!patient || calm ? src : undefined);
  return <Screen map={video ?? still} />;
}

/** A newsstand in the world. Registers itself so E opens the reader. */
export function NewsKiosk({ news, spot }: { news: NewsIndex; spot: NewsSpot }) {
  const touch = useTouchMode();
  useEffect(() => {
    // The reading spot is just in front of the screen.
    const fx = spot.x + Math.sin(spot.ry) * 3.2;
    const fz = spot.z + Math.cos(spot.ry) * 3.2;
    return registerInteractable(kioskSpec(spot), fx, fz);
  }, [spot]);
  // Low graphics (phones): the clip plays only at the stands close by, and the rest show its poster.
  const lean = quality().streaming;
  const poster = useImageTexture(lean && news.breaking?.poster ? NEWS_DIR + news.breaking.poster : undefined);
  const cover = useImageTexture(NEWS_DIR + news.pages[0].file);
  return (
    <group position={[spot.x, 0, spot.z]} rotation={[0, spot.ry, 0]}>
      {/* base + posts */}
      <mesh geometry={box} material={frameMat} position={[0, 0.15, 0]} scale={[7.5, 0.3, 3]} />
      <mesh geometry={box} material={frameMat} position={[-1.6, 2.4, -0.6]} scale={[0.25, 4.5, 0.25]} />
      <mesh geometry={box} material={frameMat} position={[1.6, 2.4, -0.6]} scale={[0.25, 4.5, 0.25]} />
      {/* breaking-news screen */}
      <mesh geometry={box} material={frameMat} position={[0, 3.3, -0.62]} scale={[3.5, 3.5, 0.12]} />
      {news.breaking ? (
        <Nearby within={CLIP_RANGE} otherwise={<Screen map={poster} />}>
          <ClipScreen src={NEWS_DIR + news.breaking.video} still={poster} patient={lean} />
        </Nearby>
      ) : (
        <Screen map={null} />
      )}
      <mesh position={[0, 5.2, -0.55]}>
        <planeGeometry args={[3.5, 0.32]} />
        <meshBasicMaterial color="#dc2626" toneMapped={false} />
      </mesh>
      {/* the issue's cover on a stand beside the screen */}
      <group position={[2.9, 1.9, 0]} rotation={[-0.15, -0.35, 0]}>
        <mesh geometry={box} material={frameMat} position={[0, 0, -0.05]} scale={[1.9, 2.5, 0.08]} />
        <mesh position={[0, 0, 0.001]}>
          <planeGeometry args={[1.75, 2.33]} />
          {cover ? <meshBasicMaterial key="cover" map={cover} toneMapped={false} /> : <meshBasicMaterial key="blank" color="#1a1238" />}
        </mesh>
      </group>
      <pointLight position={[0, 4, 2]} color="#c084fc" intensity={30} distance={12} />
      <Html position={[0, 5.75, -0.5]} center distanceFactor={14} style={{ pointerEvents: "none" }}>
        <div className="whitespace-nowrap rounded border border-red-500/70 bg-black/75 px-2 py-1 text-center text-[11px] font-bold uppercase tracking-wider text-red-400">
          Astro-News · Breaking
          <div className="text-[9px] font-normal normal-case text-white/70">{touch ? `Walk up and tap Read for issue ${news.issue}` : `Press E here to read issue ${news.issue}`}</div>
        </div>
      </Html>
    </group>
  );
}

/** The reader: one page at a time, arrows or ←/→ to turn, Esc to close. */
export function NewsReader({ news }: { news: NewsIndex }) {
  const [page, setPage] = useState(0);
  const n = news.pages.length;
  const go = useMemo(() => (d: number) => setPage((p) => Math.min(n - 1, Math.max(0, p + d))), [n]);

  useEffect(() => {
    document.exitPointerLock?.();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") endTalk();
      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") go(1);
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") go(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go]);

  // Warm the next page so turning is instant.
  useEffect(() => {
    const next = news.pages[page + 1];
    if (next) new Image().src = NEWS_DIR + next.file;
  }, [page, news.pages]);

  const p = news.pages[page];
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm">
      <div className="flex h-full max-h-full w-full max-w-3xl flex-col">
        <div className="mb-2 flex items-center justify-between gap-2 text-white">
          <div>
            <div className="text-sm font-black uppercase tracking-wider text-fuchsia-300">Astro-News · Issue {news.issue}</div>
            <div className="text-[11px] text-white/60">
              {news.date} · {p.title} · page {page + 1} of {n}
            </div>
          </div>
          <button type="button" onClick={endTalk} className="rounded bg-white/10 px-3 py-1 text-xs hover:bg-white/20">
            Close <span className="text-white/50 touchui:hidden">(Esc)</span>
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={NEWS_DIR + p.file} alt={`Astro-News issue ${news.issue}, ${p.title}`} className="mx-auto h-full w-auto max-w-full rounded-lg object-contain shadow-2xl" />
          <button
            type="button"
            onClick={() => go(-1)}
            disabled={page === 0}
            aria-label="Previous page"
            className="absolute left-0 top-1/2 -translate-y-1/2 rounded-full bg-black/70 px-3 py-2 text-2xl text-white disabled:opacity-20"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            disabled={page === n - 1}
            aria-label="Next page"
            className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full bg-black/70 px-3 py-2 text-2xl text-white disabled:opacity-20"
          >
            ›
          </button>
        </div>
      </div>
    </div>
  );
}
