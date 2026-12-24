"use client";

/**
 * Graphics quality: "high" for gaming PCs and good laptops, "low" for phones,
 * tablets and weak integrated graphics (old Intel HD and the like).
 *
 * The player picks Auto (default), High or Low with the ⚙ button in the HUD;
 * the choice is kept in localStorage. Auto starts from what the device looks
 * like (touch screen, little memory, few cores, a known-weak GPU) and also
 * drops to low by itself if the frame rate stays poor (see FrameGuard in
 * hub-scene), which it remembers for a day. `?quality=low|high` in the URL overrides everything (testing).
 *
 * Low means: render at (at most) 1 device pixel, no antialiasing, no glow,
 * nearer fog, full lot detail only close by, lots hidden sooner, and hero
 * buildings only downloaded once you've actually been near them (phones,
 * iPhones especially, reload a page that uses too much memory).
 *
 * Low is also the memory diet. A phone browser closes a page that takes too
 * much memory, and the open world unpacked is ~800 MB of textures:
 *  - model textures are shrunk as they load (texture-budget.ts), and
 *  - a match, and the start screen, build only the Arena (see `arenaOnly`),
 *    not the city, ships and shops around it.
 * If the game still closed by itself on the last visit (load-report.ts), this
 * visit runs on the lightest settings of all, so nobody is stuck in a loop of
 * a page that keeps closing.
 */
import { closedUnexpectedly } from "./load-report";

export type QualityChoice = "auto" | "high" | "low";
export type QualityTier = "high" | "low";

export interface QualitySettings {
  tier: QualityTier;
  /** Canvas pixel ratio range. */
  dpr: [number, number];
  antialias: boolean;
  bloom: boolean;
  /** Fog [near, far] in metres. */
  fog: [number, number];
  /** Full lot detail within this. */
  lotDetail: number;
  /** Lots hidden beyond this. */
  lotHide: number;
  /** Hero buildings load only once you've been within lotDetail. */
  lazyHeroes: boolean;
  /** Longest side of a model texture, in pixels; 0 = as the artists made them. */
  textureMax: number;
  /**
   * In a match and behind the start screen, always build only the Arena, not the world around
   * it. (Where this is off, HubScene still does so until the player first enters the open world,
   * so a first match never waits for the city; after that the world stays built through matches.)
   */
  arenaOnly: boolean;
  /**
   * Build the open world as the player reaches it, not all at once: only what is within sight
   * (inside the fog) exists, the rest is built on the way there (nearby.tsx).
   */
  streaming: boolean;
  /**
   * A surrounding picture for metal and glass to reflect. Making it is the single slowest step
   * of starting the game (about a quarter of the work before the start screen), and Low's plain
   * materials have nothing shiny to show it on, so Low is lit by its lamps alone.
   */
  reflections: boolean;
  /** The lightest settings, in use because the game closed by itself here before. */
  safe: boolean;
}

const HIGH: QualitySettings = {
  tier: "high",
  dpr: [1, 1.6],
  antialias: true,
  bloom: true,
  fog: [160, 700],
  lotDetail: 150,
  lotHide: 520,
  lazyHeroes: false,
  textureMax: 0,
  arenaOnly: false,
  streaming: false,
  reflections: true,
  safe: false,
};

const LOW: QualitySettings = {
  tier: "low",
  dpr: [0.75, 1],
  antialias: false,
  bloom: false,
  fog: [110, 470],
  lotDetail: 90,
  lotHide: 360,
  lazyHeroes: true,
  textureMax: 512,
  arenaOnly: true,
  streaming: true,
  reflections: false,
  safe: false,
};

/** After the game closed by itself on this device: Low, with smaller pictures still. */
const SAFE: QualitySettings = {
  ...LOW,
  dpr: [0.6, 0.85],
  textureMax: 256,
  safe: true,
};

const KEY = "astroworld:quality:v1";
/**
 * When Auto last stepped down because High ran poorly here. Kept for a day, so
 * the next visits start smooth instead of lagging for 30 s and stepping down
 * again; after that High gets another chance (plugged in, cooler, new driver).
 */
const DROPPED_KEY = "astroworld:quality:auto-dropped";
const DROPPED_FOR_MS = 24 * 60 * 60 * 1000;

function readDropped(): boolean {
  try {
    const at = Number(localStorage.getItem(DROPPED_KEY));
    return at > 0 && Date.now() - at < DROPPED_FOR_MS;
  } catch {
    return false;
  }
}

function writeDropped(on: boolean) {
  try {
    if (on) localStorage.setItem(DROPPED_KEY, String(Date.now()));
    else localStorage.removeItem(DROPPED_KEY);
  } catch {
    /* storage blocked: this visit only */
  }
}

/** Integrated or mobile GPUs that can't carry the full world at a good frame rate. */
const WEAK_GPU = /Intel\(R\) HD Graphics|Intel\(R\) HD|HD Graphics [2-6]\d{2,3}|Mali-[GT]?\d|Adreno \(TM\) [3-6]\d\d|PowerVR|SwiftShader|llvmpipe|Software/i;

function gpuName(): string {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") ?? c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  } catch {
    return "";
  }
}

/** Why auto picked low (shown in the settings tooltip), or "" for high. */
function detectLow(): string {
  if (typeof window === "undefined") return "";
  if (window.matchMedia("(pointer: coarse)").matches) return "phone or tablet";
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 4) return "low memory";
  if (nav.hardwareConcurrency && nav.hardwareConcurrency <= 2) return "few CPU cores";
  if (WEAK_GPU.test(gpuName())) return "integrated graphics";
  return "";
}

interface QualityState {
  choice: QualityChoice;
  /** Auto's reason for low ("" = auto would pick high). */
  autoReason: string;
  /** Auto dropped to low at runtime because the frame rate stayed poor. */
  autoDropped: boolean;
  /** The game closed by itself on the last visit: lightest settings (unless High is picked by hand). */
  safe: boolean;
  settings: QualitySettings;
}

function readChoice(): QualityChoice {
  if (typeof window === "undefined") return "auto";
  const url = new URLSearchParams(window.location.search).get("quality");
  if (url === "low" || url === "high") return url;
  try {
    const v = localStorage.getItem(KEY);
    if (v === "low" || v === "high" || v === "auto") return v;
  } catch {
    /* storage blocked: default */
  }
  return "auto";
}

function resolve(choice: QualityChoice, autoReason: string, autoDropped: boolean, safe: boolean): QualitySettings {
  if (choice === "high") return HIGH;
  // Lightest only where Low already applies: a strong PC whose browser was closed some other way keeps High.
  if (choice === "low" || autoReason || autoDropped) return safe ? SAFE : LOW;
  return HIGH;
}

let state: QualityState | null = null;
const SERVER: QualityState = { choice: "auto", autoReason: "", autoDropped: false, safe: false, settings: HIGH };
const subs = new Set<() => void>();

function get(): QualityState {
  if (typeof window === "undefined") return SERVER;
  if (!state) {
    const choice = readChoice();
    const autoReason = detectLow();
    const autoDropped = readDropped();
    const safe = closedUnexpectedly();
    state = { choice, autoReason, autoDropped, safe, settings: resolve(choice, autoReason, autoDropped, safe) };
  }
  return state;
}

function set(next: Omit<QualityState, "settings">) {
  state = { ...next, settings: resolve(next.choice, next.autoReason, next.autoDropped, next.safe) };
  subs.forEach((cb) => cb());
}

export const qualityStore = {
  get,
  getServer: () => SERVER,
  subscribe: (cb: () => void) => {
    subs.add(cb);
    return () => void subs.delete(cb);
  },
};

/** The current settings, for code outside React (per-frame LOD). */
export const quality = () => get().settings;

export function setQualityChoice(choice: QualityChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* storage blocked: still applies for this visit */
  }
  // Picking anything by hand also forgets an earlier automatic step-down.
  writeDropped(false);
  set({ ...get(), choice, autoDropped: false });
}

/** Auto mode only: the frame rate stayed poor on high, go low. Returns whether it changed. */
export function autoDropToLow(): boolean {
  const s = get();
  if (s.choice !== "auto" || s.settings.tier === "low") return false;
  writeDropped(true);
  set({ ...s, autoDropped: true });
  return true;
}

/** Auto → High → Low → Auto, for the HUD button. */
export function nextChoice(c: QualityChoice): QualityChoice {
  return c === "auto" ? "high" : c === "high" ? "low" : "auto";
}
