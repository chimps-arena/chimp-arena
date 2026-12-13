"use client";

/**
 * Phone and tablet controls: two thumbs, like any mobile shooter.
 *
 *  - Left thumb: a stick that appears wherever the thumb lands (bottom-left
 *    area). Push it all the way forward to sprint.
 *  - Right thumb: drag anywhere else to look around. Dragging on the FIRE
 *    button also turns the view, so you can shoot and track a target with the
 *    same thumb.
 *  - Buttons bottom-right: fire, aim (tap on / tap off), jump, crouch, reload.
 *    In the Core (safe zone) the weapon buttons step aside; in a rover only
 *    the stick and "walk" remain.
 *
 * Every finger is followed by its own pointer id, so any number of fingers can
 * be down at once and a second touch never steals or freezes the first.
 * The controls only write to the shared TouchInput; the controller in
 * hub-scene.tsx reads it once a frame.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { npcSpec, npcTalkStore, toggleTalk } from "./npcs";
import { startAudio } from "./audio";

/** Touch controls write here; the controller reads it each frame. */
export interface TouchInput {
  move: { x: number; y: number };
  look: { dx: number; dy: number };
  fire: boolean;
  aim: boolean;
  jump: boolean;
  /** One-shot taps, cleared by the controller once handled. */
  crouch: boolean;
  reload: boolean;
  view: boolean;
}

export function emptyTouchInput(): TouchInput {
  return { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, fire: false, aim: false, jump: false, crouch: false, reload: false, view: false };
}

/** Let go of everything (a dialog opened, the tab was hidden, the controls went away). */
export function releaseTouchInput(t: TouchInput) {
  t.move = { x: 0, y: 0 };
  t.look = { dx: 0, dy: 0 };
  t.fire = false;
  t.aim = false;
  t.jump = false;
}

const STICK_R = 56;
/**
 * Where the controls rest. Upright, they sit above the health bar that runs
 * along the bottom; sideways there is room beside it, so they drop lower and
 * leave more of the short screen clear.
 */
const REST = "bottom-20 landscape:bottom-5";

/** Follow one finger across an element: start, moves (with deltas), end. */
function useFinger(on: { start?: (x: number, y: number) => void; move?: (x: number, y: number, dx: number, dy: number) => void; end?: () => void }) {
  const id = useRef<number | null>(null);
  const last = useRef({ x: 0, y: 0 });
  const handlers = useRef(on);
  useEffect(() => {
    handlers.current = on;
  });
  const down = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (id.current !== null) return;
    id.current = e.pointerId;
    last.current = { x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* the finger already left */
    }
    startAudio();
    handlers.current.start?.(e.clientX, e.clientY);
  }, []);
  const move = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerId !== id.current) return;
    const dx = e.clientX - last.current.x;
    const dy = e.clientY - last.current.y;
    last.current = { x: e.clientX, y: e.clientY };
    handlers.current.move?.(e.clientX, e.clientY, dx, dy);
  }, []);
  const up = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerId !== id.current) return;
    id.current = null;
    handlers.current.end?.();
  }, []);
  return { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up };
}

function Stick({ inputRef, hint, onUsed }: { inputRef: React.RefObject<TouchInput>; hint: boolean; onUsed: () => void }) {
  const zone = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const origin = useRef({ x: 0, y: 0 });
  const finger = useFinger({
    start: (x, y) => {
      const r = zone.current!.getBoundingClientRect();
      // Keep the whole stick on screen even when the thumb lands at the edge.
      const ox = Math.min(Math.max(x, r.left + STICK_R + 8), r.right - 8);
      const oy = Math.min(Math.max(y, r.top + 8), r.bottom - STICK_R - 8);
      origin.current = { x: ox, y: oy };
      setAt({ x: ox - r.left, y: oy - r.top });
      setKnob({ x: 0, y: 0 });
      onUsed();
    },
    move: (x, y) => {
      let dx = x - origin.current.x;
      let dy = y - origin.current.y;
      const len = Math.hypot(dx, dy);
      if (len > STICK_R) {
        dx = (dx / len) * STICK_R;
        dy = (dy / len) * STICK_R;
      }
      setKnob({ x: dx, y: dy });
      // A small dead zone so a resting thumb doesn't creep.
      const dead = len < 7;
      inputRef.current.move = dead ? { x: 0, y: 0 } : { x: dx / STICK_R, y: dy / STICK_R };
    },
    end: () => {
      setAt(null);
      setKnob({ x: 0, y: 0 });
      inputRef.current.move = { x: 0, y: 0 };
    },
  });
  const sprinting = knob.y / STICK_R < -0.95;
  return (
    <div ref={zone} className="pointer-events-auto absolute bottom-0 left-0 z-[11] h-[62%] w-[46%] touch-none" {...finger}>
      {at ? (
        <div className="pointer-events-none absolute" style={{ left: at.x, top: at.y }}>
          <div
            className={`absolute rounded-full border-2 bg-black/30 ${sprinting ? "border-amber-300/80" : "border-white/35"}`}
            style={{ width: STICK_R * 2, height: STICK_R * 2, left: -STICK_R, top: -STICK_R }}
          />
          <div
            className={`absolute h-14 w-14 rounded-full shadow-lg ${sprinting ? "bg-amber-400/90" : "bg-violet-500/85"}`}
            style={{ left: -28, top: -28, transform: `translate(${knob.x}px, ${knob.y}px)` }}
          />
        </div>
      ) : (
        // Resting: a faint ring that shows where the left thumb goes.
        <div className={`pointer-events-none absolute left-5 ${REST}`}>
          <div className="flex h-28 w-28 items-center justify-center rounded-full border-2 border-white/20 bg-black/25">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-500/45 text-[9px] font-black uppercase tracking-wider text-white/90">{hint ? "Move" : ""}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function PadButton({
  label,
  sub,
  size,
  pos,
  tone = "plain",
  lit = false,
  dim = false,
  onDown,
  onUp,
  onDrag,
}: {
  label: string;
  sub?: string;
  size: number;
  pos: { right: number; bottom: number };
  tone?: "fire" | "plain" | "go";
  lit?: boolean;
  dim?: boolean;
  onDown?: () => void;
  onUp?: () => void;
  onDrag?: (dx: number, dy: number) => void;
}) {
  const [held, setHeld] = useState(false);
  const finger = useFinger({
    start: () => {
      setHeld(true);
      onDown?.();
    },
    move: (_x, _y, dx, dy) => onDrag?.(dx, dy),
    end: () => {
      setHeld(false);
      onUp?.();
    },
  });
  const colour =
    tone === "fire"
      ? "border-red-300/70 bg-red-600/75 text-white"
      : tone === "go"
        ? "border-amber-300/70 bg-amber-500/70 text-black"
        : lit
          ? "border-amber-300 bg-amber-400/80 text-black"
          : "border-white/35 bg-black/45 text-white";
  return (
    <button
      type="button"
      aria-label={sub ? `${label} ${sub}` : label}
      className={`pointer-events-auto absolute flex touch-none select-none flex-col items-center justify-center rounded-full border-2 font-black uppercase leading-none tracking-wide backdrop-blur-[2px] transition-transform ${colour} ${held ? "scale-90 brightness-125" : ""} ${dim ? "opacity-35" : ""}`}
      style={{ width: size, height: size, right: pos.right, bottom: pos.bottom, fontSize: size >= 70 ? 13 : 10 }}
      onContextMenu={(e) => e.preventDefault()}
      {...finger}
    >
      {label}
      {sub && <span className="mt-0.5 text-[8px] font-bold normal-case tracking-normal opacity-80">{sub}</span>}
    </button>
  );
}

export interface TouchHud {
  armed: boolean;
  aiming: boolean;
  crouch: boolean;
  reloading: boolean;
}

export function TouchControls({
  inputRef,
  hud,
  rover,
  onToggleRover,
}: {
  /** The shared input the game reads each frame (a ref: written from finger events, never during render). */
  inputRef: React.RefObject<TouchInput>;
  hud: TouchHud;
  rover: boolean;
  onToggleRover: () => void;
}) {
  const talk = useSyncExternalStore(npcTalkStore.subscribe, npcTalkStore.get, npcTalkStore.get);
  const talking = talk.talking !== null;
  const [usedStick, setUsedStick] = useState(false);
  const [usedLook, setUsedLook] = useState(false);

  const turn = useCallback(
    (dx: number, dy: number) => {
      inputRef.current.look.dx += dx;
      inputRef.current.look.dy += dy;
      if (Math.abs(dx) + Math.abs(dy) > 2) setUsedLook(true);
    },
    [inputRef],
  );
  const look = useFinger({ move: (_x, _y, dx, dy) => turn(dx, dy) });
  // The "drag to look" hint never outstays its welcome.
  useEffect(() => {
    const t = setTimeout(() => setUsedLook(true), 12000);
    return () => clearTimeout(t);
  }, []);

  // Nothing stays pressed when the controls go away or the weapon is put away.
  useEffect(() => {
    if (talking) releaseTouchInput(inputRef.current);
  }, [talking, inputRef]);
  useEffect(() => {
    if (!hud.armed) {
      inputRef.current.fire = false;
      inputRef.current.aim = false;
    }
  }, [hud.armed, inputRef]);
  useEffect(() => {
    const drop = () => releaseTouchInput(inputRef.current);
    const hidden = () => {
      if (document.hidden) drop();
    };
    window.addEventListener("blur", drop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", drop);
      document.removeEventListener("visibilitychange", hidden);
      drop();
    };
  }, [inputRef]);

  if (talking) return null;

  // In a rover there is no "Talk" prompt on screen, so anything usable nearby
  // (the Grand Prix start line) gets its own button.
  const near = rover ? npcSpec(talk.near) : null;

  return (
    <>
      {/* right thumb: drag anywhere to look */}
      <div className="absolute inset-0 z-10 touch-none" {...look} />
      <Stick inputRef={inputRef} hint={!usedStick} onUsed={() => setUsedStick(true)} />

      {/* first-time hints, gone as soon as each thumb has been used */}
      {!usedLook && (
        <div className="pointer-events-none absolute inset-x-0 top-[58%] z-[12] flex justify-center text-[11px] font-bold uppercase tracking-widest text-white/85">
          <span className="rounded bg-black/60 px-2 py-1">Drag the screen to look around</span>
        </div>
      )}

      {/* right-hand buttons */}
      <div className={`pointer-events-none absolute right-3 z-20 h-44 w-44 ${REST}`}>
        {rover ? (
          <>
            <PadButton label="Walk" sub="leave rover" size={72} pos={{ right: 0, bottom: 0 }} tone="go" onDown={onToggleRover} />
            {near && <PadButton label={near.kind === "trial" ? "Start" : "Use"} size={56} pos={{ right: 84, bottom: 8 }} lit onDown={() => toggleTalk()} />}
          </>
        ) : (
          <>
            {hud.armed ? (
              <PadButton
                label={hud.reloading ? "···" : "Fire"}
                size={78}
                pos={{ right: 0, bottom: 0 }}
                tone="fire"
                onDown={() => {
                  inputRef.current.fire = true;
                }}
                onUp={() => {
                  inputRef.current.fire = false;
                }}
                onDrag={turn}
              />
            ) : (
              <PadButton label="Safe" sub="zone" size={78} pos={{ right: 0, bottom: 0 }} dim onDrag={turn} />
            )}
            <PadButton
              label="Jump"
              size={54}
              pos={{ right: 6, bottom: 90 }}
              onDown={() => {
                inputRef.current.jump = true;
              }}
              onDrag={turn}
            />
            <PadButton
              label="Crouch"
              size={48}
              pos={{ right: 70, bottom: 124 }}
              lit={hud.crouch}
              onDown={() => {
                inputRef.current.crouch = true;
              }}
            />
            {hud.armed && (
              <>
                <PadButton
                  label="Aim"
                  size={54}
                  pos={{ right: 90, bottom: 4 }}
                  lit={hud.aiming}
                  onDown={() => {
                    inputRef.current.aim = !inputRef.current.aim;
                  }}
                  onDrag={turn}
                />
                <PadButton
                  label="Load"
                  size={48}
                  pos={{ right: 82, bottom: 68 }}
                  dim={hud.reloading}
                  onDown={() => {
                    inputRef.current.reload = true;
                  }}
                />
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

/* ============================== phone screen helpers ============================== */

/** While mounted on a touch device: no page scroll, no pull-to-refresh, no pinch or long-press menus, screen stays awake. */
export function usePhoneScreen(active: boolean, root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!active) return;
    const html = document.documentElement;
    const body = document.body;
    const before = { ho: html.style.overflow, bo: body.style.overflow, hb: html.style.overscrollBehavior, bb: body.style.overscrollBehavior };
    html.style.overflow = body.style.overflow = "hidden";
    html.style.overscrollBehavior = body.style.overscrollBehavior = "none";
    window.scrollTo(0, 0);

    const el = root.current;
    const stop = (e: Event) => e.preventDefault();
    // iOS Safari: pinch and the long-press magnifier/menu.
    el?.addEventListener("gesturestart", stop);
    el?.addEventListener("gesturechange", stop);
    el?.addEventListener("contextmenu", stop);

    // Keep the screen on while playing (it would dim: nobody is "typing").
    type Sentinel = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (kind: "screen") => Promise<Sentinel> } };
    let lock: Sentinel | null = null;
    let gone = false;
    const wake = () => {
      if (document.hidden || !nav.wakeLock) return;
      nav.wakeLock
        .request("screen")
        .then((s) => {
          if (gone) void s.release();
          else lock = s;
        })
        .catch(() => {});
    };
    wake();
    document.addEventListener("visibilitychange", wake);

    return () => {
      gone = true;
      html.style.overflow = before.ho;
      body.style.overflow = before.bo;
      html.style.overscrollBehavior = before.hb;
      body.style.overscrollBehavior = before.bb;
      el?.removeEventListener("gesturestart", stop);
      el?.removeEventListener("gesturechange", stop);
      el?.removeEventListener("contextmenu", stop);
      document.removeEventListener("visibilitychange", wake);
      void lock?.release().catch(() => {});
    };
  }, [active, root]);
}

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void; webkitFullscreenEnabled?: boolean };

/** Real full screen (hides the browser bars) where the browser allows it: Android phones, tablets, desktops. Not iPhone. */
export function useFullscreen(root: React.RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false);
  const [can] = useState(() => {
    const d = document as FsDocument;
    return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
  });
  useEffect(() => {
    const d = document as FsDocument;
    const sync = () => setOn(!!(d.fullscreenElement || d.webkitFullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);
  const toggle = useCallback(() => {
    const d = document as FsDocument;
    const el = root.current as FsElement | null;
    if (!el) return;
    if (d.fullscreenElement || d.webkitFullscreenElement) {
      if (d.exitFullscreen) void d.exitFullscreen().catch(() => {});
      else d.webkitExitFullscreen?.();
      return;
    }
    const turn = () => {
      // Sideways is the better way to play; phones that can't be turned by a page just ignore this.
      const o = screen.orientation as ScreenOrientation & { lock?: (kind: string) => Promise<void> };
      o?.lock?.("landscape").catch(() => {});
    };
    if (el.requestFullscreen) el.requestFullscreen({ navigationUI: "hide" }).then(turn).catch(() => {});
    else el.webkitRequestFullscreen?.();
  }, [root]);
  return { can, on, toggle };
}
