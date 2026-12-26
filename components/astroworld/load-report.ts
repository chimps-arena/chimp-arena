"use client";

/**
 * What happened to this visit, told by the device itself.
 *
 * A phone browser closes a page that takes too much memory, without a word:
 * no error, nothing in any log, and nobody on the team is holding that phone.
 * So each visit leaves a small note in the browser's own storage: how far it
 * got ("open", "door", "fight", "joined", "playing"), how many models it had
 * loaded, and when it was last alive. A visit that ends normally (the tab is
 * closed, the player leaves, the app goes to the background) says so.
 *
 * The next time the game opens on that device, a note that never said goodbye
 * means the page was closed under the player. Two things follow:
 *  - this visit and the next day's run on the lightest graphics, a week's if it
 *    happens again within that day (quality.ts reads closedUnexpectedly), so
 *    nobody is stuck with a page that keeps closing, and
 *  - one short report goes to the site (app/api/astroworld/trace): the stage
 *    it died at and what kind of device it was. That is how we learn which
 *    phones cannot hold the game, and where in loading they give up.
 *
 * Errors the page does see (a script error, the graphics context being taken
 * away) are reported the same way, a few per visit at most.
 *
 * Two things that are NOT the game failing, and are kept out (both were being
 * reported until 2026-12-26, and the first put players on the lightest
 * graphics for a week):
 *  - the player leaving the game for another page of the site. The game is
 *    closed on purpose then, which releases the graphics; and whatever happens
 *    to the tab afterwards happens to the site, not to the game (leaveGame);
 *  - the graphics being taken while the page is in the background, which
 *    phones do to any tab the player is not looking at. It is reported, marked
 *    as such, and does not count against the device.
 *
 * Nothing typed by the player and nothing about their account is in the note.
 */

export type Stage = "open" | "door" | "fight" | "explore" | "joined" | "playing";

interface Visit {
  /** When the page opened, ms. */
  at: number;
  stage: Stage;
  /** When that stage began, ms. */
  stageAt: number;
  /** Last sign of life, ms. */
  seen: number;
  /** Models loaded so far. */
  models: number;
  /** The page was in the background when last seen (being closed there is normal). */
  away: boolean;
  /** The visit ended normally. */
  ended: boolean;
  /** Ran on the lightest settings. */
  safe: boolean;
  tier: string;
  /** The player went to another page of the site: the note is closed until they come back to the game. */
  left?: boolean;
  /** What the graphics card held at the last sign of life. */
  gfx?: GraphicsStats;
}

/** What the game has asked the graphics card to hold, as the 3D library counts it. */
export interface GraphicsStats {
  /** Shapes (geometries). */
  geo: number;
  /** Pictures (textures). */
  tex: number;
  /** Shader programs. */
  prog: number;
  /** Draw calls and triangles in the last frame. */
  calls: number;
  tris: number;
  /** Script memory in MB, where the browser tells (Chrome and its relatives only). */
  heapMB?: number;
}

const KEY = "astroworld:visit:v1";
// v2: a flag set before 2026-12-26 is ignored. Until then, leaving the game by its own link and
// closing the site later was counted as the game closing by itself, and set this for a week.
const SAFE_KEY = "astroworld:safe-until:v2";
const SAFE_FOR_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * The first unexplained close costs a day on the lightest graphics, not a week: from the page's
 * side a laptop put to sleep, or a browser ended from the task bar, looks exactly like a phone
 * that ran out of memory. A second one while the first still counts is a pattern: a week.
 */
const SAFE_FIRST_MS = 24 * 60 * 60 * 1000;
/** A note older than this says nothing about today. */
const FRESH_MS = 6 * 60 * 60 * 1000;
const BEAT_MS = 5_000;
const MAX_REPORTS = 4;

let visit: Visit | null = null;
let previous: Visit | null = null;
let started = false;
let reports = 0;
const told = new Set<string>();
let statsSource: (() => GraphicsStats | null) | null = null;

/** The scene says how to count what it holds (hub-scene.tsx, when the canvas is made). */
export function setGraphicsStats(source: (() => GraphicsStats | null) | null) {
  statsSource = source;
}

function readStats(): GraphicsStats | undefined {
  try {
    const g = statsSource?.();
    if (!g) return undefined;
    const heap = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
    return typeof heap === "number" ? { ...g, heapMB: Math.round(heap / 1048576) } : g;
  } catch {
    return undefined;
  }
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function save() {
  if (!visit) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(visit));
  } catch {
    /* storage blocked or full: this visit simply leaves no note */
  }
}

function gpuName(): string {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") ?? c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return "none";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  } catch {
    return "";
  }
}

function device() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string } };
  return {
    screen: `${window.innerWidth}x${window.innerHeight}`,
    dpr: Math.round(window.devicePixelRatio * 100) / 100,
    memory: nav.deviceMemory ?? null,
    cores: nav.hardwareConcurrency ?? null,
    touch: window.matchMedia("(pointer: coarse)").matches,
    net: nav.connection?.effectiveType ?? null,
    gpu: gpuName(),
  };
}

type Kind = "closed" | "error" | "graphics-lost";

function send(kind: Kind, about: Visit, detail?: string) {
  if (reports >= MAX_REPORTS) return;
  const once = `${kind}:${detail ?? ""}`;
  if (told.has(once)) return;
  told.add(once);
  reports++;
  const body = JSON.stringify({
    kind,
    stage: about.stage,
    lived: Math.round((about.seen - about.at) / 1000),
    inStage: Math.round((about.seen - about.stageAt) / 1000),
    models: about.models,
    safe: about.safe,
    tier: about.tier,
    detail: detail?.slice(0, 300),
    // What the graphics card held: as it is now for a problem seen happening, as last noted for a page that closed.
    gfx: (kind === "closed" ? undefined : readStats()) ?? about.gfx,
    // Only a problem seen happening knows whether the player was looking at the page.
    hidden: kind === "closed" ? undefined : document.hidden,
    device: device(),
  });
  try {
    // keepalive: still sent if the page is on its way out.
    void fetch("/api/astroworld/trace", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    /* never let a report break the game */
  }
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  const before = read<Visit>(KEY);
  const now = Date.now();
  // A browser that set this tab aside to save memory (Chrome and Edge do it to tabs nobody is
  // using, and say so on the reload) did not have the game fail under a player.
  const setAside = (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true;
  if (before && !before.ended && !before.away && !before.left && !setAside && now - before.seen < FRESH_MS) {
    previous = before;
    try {
      const again = Number(read<number>(SAFE_KEY)) > now;
      localStorage.setItem(SAFE_KEY, String(now + (again ? SAFE_FOR_MS : SAFE_FIRST_MS)));
    } catch {
      /* storage blocked: this visit only */
    }
  }
  visit = { at: now, stage: "open", stageAt: now, seen: now, models: 0, away: document.hidden, ended: false, safe: false, tier: "" };
  save();
  // Sent a moment later, so it never competes with the game's own first downloads.
  if (previous) setTimeout(() => previous && send("closed", previous), 3_000);

  setInterval(() => {
    // Not while the player is on another page of the site: "last seen" means last seen in the game.
    if (!visit || document.hidden || visit.left) return;
    visit.seen = Date.now();
    visit.gfx = readStats() ?? visit.gfx;
    save();
  }, BEAT_MS);
  document.addEventListener("visibilitychange", () => {
    if (!visit) return;
    visit.away = document.hidden;
    visit.seen = Date.now();
    save();
  });
  // A tab the browser freezes (the step before it sets one aside) is as good as in the background.
  document.addEventListener("freeze", () => {
    if (!visit) return;
    visit.away = true;
    save();
  });
  document.addEventListener("resume", () => {
    if (!visit) return;
    visit.away = document.hidden;
    visit.seen = Date.now();
    save();
  });
  // pagehide, not unload: it is the one phones fire, and it fires for the back/forward cache too.
  window.addEventListener("pagehide", () => {
    if (!visit) return;
    visit.ended = true;
    save();
  });
  window.addEventListener("pageshow", (e) => {
    if (!visit || !e.persisted) return;
    visit.ended = false;
    save();
  });
  window.addEventListener("error", (e) => {
    // Failed downloads of pictures and scripts arrive here too, with no message: not ours to report.
    if (!e.message) return;
    noteProblem("error", `${e.message} @ ${(e.filename ?? "").split("/").pop() ?? ""}:${e.lineno ?? 0}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as { message?: string } | string | undefined;
    noteProblem("error", `unhandled: ${typeof r === "string" ? r : (r?.message ?? "unknown")}`);
  });
}

/** True when the game was closed under the player on a recent visit to this device. */
export function closedUnexpectedly(): boolean {
  if (typeof window === "undefined") return false;
  start();
  if (new URLSearchParams(window.location.search).get("safe") === "1") return true;
  const until = Number(read<number>(SAFE_KEY));
  return until > Date.now();
}

/** The player asked for the lightest graphics (after the graphics stopped): keep them for a week. */
export function rememberSafe() {
  try {
    localStorage.setItem(SAFE_KEY, String(Date.now() + SAFE_FOR_MS));
  } catch {
    /* storage blocked */
  }
}

/** The page with the game on it has opened: the visit's note begins, at "open". */
export function beginVisit() {
  start();
}

/** The graphics settings this visit runs on. They can change mid-visit: Auto steps down when frames are slow. */
export function noteSettings(settings: { tier: string; safe: boolean }) {
  start();
  if (!visit) return;
  visit.tier = settings.tier;
  visit.safe = settings.safe;
  save();
}

/**
 * The player left the game for another page of the site (the tab stays open). The note is closed:
 * a tab that is closed or dropped later, while they read the leaderboard, is not the game closing.
 */
export function leaveGame() {
  if (!visit) return;
  visit.left = true;
  visit.seen = Date.now();
  save();
}

/** How far this visit has got. */
export function markStage(stage: Stage) {
  start();
  if (!visit) return;
  // Back in the game from another page of the site: a new stay, counted from now.
  if (visit.left) {
    visit.left = false;
    visit.at = visit.stageAt = visit.seen = Date.now();
    visit.stage = "open";
    visit.gfx = undefined;
  }
  if (visit.stage === stage) return;
  // "open" is where a visit starts. A player who comes back to the game from another page of the
  // site opens the page again after the game inside it has already said "door": keep that.
  if (stage === "open") return;
  visit.stage = stage;
  visit.stageAt = visit.seen = Date.now();
  save();
}

/** One more model is loaded (texture-budget.ts sees every one). */
export function noteModel() {
  if (!visit) return;
  visit.models++;
}

/** Something went wrong that the page could see. */
export function noteProblem(kind: "error" | "graphics-lost", detail: string) {
  start();
  // On another page of the site, a script error is that page's, not the game's.
  if (!visit || visit.left) return;
  visit.seen = Date.now();
  send(kind, visit, detail);
}
