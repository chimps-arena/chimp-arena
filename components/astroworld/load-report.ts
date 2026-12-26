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
 *  - this visit and the next week's run on the lightest graphics
 *    (quality.ts reads closedUnexpectedly), so nobody is stuck with a page
 *    that keeps closing, and
 *  - one short report goes to the site (app/api/astroworld/trace): the stage
 *    it died at and what kind of device it was. That is how we learn which
 *    phones cannot hold the game, and where in loading they give up.
 *
 * Errors the page does see (a script error, the graphics context being taken
 * away) are reported the same way, a few per visit at most.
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
}

const KEY = "astroworld:visit:v1";
const SAFE_KEY = "astroworld:safe-until";
const SAFE_FOR_MS = 7 * 24 * 60 * 60 * 1000;
/** A note older than this says nothing about today. */
const FRESH_MS = 6 * 60 * 60 * 1000;
const BEAT_MS = 5_000;
const MAX_REPORTS = 4;

let visit: Visit | null = null;
let previous: Visit | null = null;
let started = false;
let reports = 0;
const told = new Set<string>();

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
  if (before && !before.ended && !before.away && now - before.seen < FRESH_MS) {
    previous = before;
    try {
      localStorage.setItem(SAFE_KEY, String(now + SAFE_FOR_MS));
    } catch {
      /* storage blocked: this visit only */
    }
  }
  visit = { at: now, stage: "open", stageAt: now, seen: now, models: 0, away: document.hidden, ended: false, safe: false, tier: "" };
  save();
  // Sent a moment later, so it never competes with the game's own first downloads.
  if (previous) setTimeout(() => previous && send("closed", previous), 3_000);

  setInterval(() => {
    if (!visit || document.hidden) return;
    visit.seen = Date.now();
    save();
  }, BEAT_MS);
  document.addEventListener("visibilitychange", () => {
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

/** How far this visit has got. */
export function markStage(stage: Stage, settings?: { tier: string; safe: boolean }) {
  start();
  if (!visit) return;
  if (settings) {
    visit.tier = settings.tier;
    visit.safe = settings.safe;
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
  if (!visit) return;
  visit.seen = Date.now();
  send(kind, visit, detail);
}
