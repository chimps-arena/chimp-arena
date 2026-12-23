"use client";

/**
 * The front door: the first thing anyone sees. The world turns slowly behind
 * it while it loads, and there are two ways in:
 *
 * - Fight now: straight into an Arena match (bots fill the ring, so there is
 *   always one to join);
 * - Explore: the open world, with the story.
 *
 * Nobody is put into the world until they choose, so the Core is never full
 * of people who are only reading this screen.
 */

import Link from "next/link";
import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { ArrowLeft, Compass, Swords, Volume2, VolumeX } from "lucide-react";
import { ARENA, ARENA_MATCH, TIER_COLOR, TIER_LABEL, type CharacterLook } from "@chimp-arena/shared";
import { WalletConnect } from "@/components/wallet-connect";
import { CareerPanel, CareerStrip } from "./career";
import { FeedbackButton } from "./feedback";

/**
 * The camera while the front door is up: a slow circle above the Core, looking at the tower.
 * `arena`: above the Arena instead, where only the Arena is built (phones and Low graphics).
 */
export function DoorCam({ arena = false }: { arena?: boolean }) {
  useFrame(({ camera, clock }) => {
    const a = clock.elapsedTime * 0.045 + 0.6;
    if (arena) {
      const r = ARENA.radius + 34;
      camera.position.set(ARENA.x + Math.sin(a) * r, 27, ARENA.z + Math.cos(a) * r);
      camera.lookAt(ARENA.x, 5, ARENA.z);
      return;
    }
    camera.position.set(Math.sin(a) * 92, 30, Math.cos(a) * 92);
    camera.lookAt(0, 17, 0);
  });
  return null;
}

const MODE =
  "group pointer-events-auto flex w-full items-center gap-4 rounded-xl border px-4 py-3.5 text-left transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 active:translate-y-0 sm:px-5 sm:py-4";

export function FrontDoor({
  look,
  handle,
  touch,
  muted,
  onToggleSound,
  onFight,
  onExplore,
  onPickChimp,
  onFeedback,
  paused,
  note,
}: {
  look: CharacterLook;
  /** The signed-in player's name, if any. */
  handle?: string;
  touch: boolean;
  muted: boolean;
  onToggleSound: () => void;
  onFight: () => void;
  onExplore: () => void;
  onPickChimp: () => void;
  onFeedback: () => void;
  /** Something is open on top (the chimp picker, the feedback form): Enter is not "fight" then. */
  paused: boolean;
  /** A line under the buttons, when there is something the player should know before going in. */
  note?: string;
}) {
  // Enter = fight, the default choice.
  useEffect(() => {
    if (paused) return;
    const key = (e: KeyboardEvent) => {
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLButtonElement || a instanceof HTMLAnchorElement) return;
      if (e.key === "Enter" && !e.repeat) {
        e.preventDefault();
        onFight();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onFight, paused]);

  const mins = Math.round(ARENA_MATCH.liveMs / 60_000);
  const chimp = (
    <button
      type="button"
      onClick={onPickChimp}
      className="pointer-events-auto flex items-center gap-3 rounded-lg border border-white/15 bg-black/40 py-1.5 pl-1.5 pr-4 text-left transition-colors hover:border-violet-300"
      aria-label={`Your chimp: ${look.name}. Change`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={look.image} alt="" className="h-11 w-11 rounded-md object-cover short:h-9 short:w-9" style={{ boxShadow: `0 0 0 1.5px ${look.glow}` }} />
      <span className="leading-tight">
        <span className="block text-sm font-bold">{look.name}</span>
        <span className="gh-label block" style={{ color: TIER_COLOR[look.tier] }}>
          {TIER_LABEL[look.tier]} · change chimp
        </span>
      </span>
    </button>
  );
  return (
    <div className="absolute inset-0 z-50 flex flex-col overflow-y-auto text-white">
      {/* dark at the left and bottom, where the words are; the world shows through the rest */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(7,5,26,0.94)_0%,rgba(7,5,26,0.72)_38%,rgba(7,5,26,0.12)_72%),linear-gradient(0deg,rgba(7,5,26,0.9)_0%,rgba(7,5,26,0)_38%)] portrait:bg-[linear-gradient(0deg,rgba(7,5,26,0.96)_0%,rgba(7,5,26,0.8)_55%,rgba(7,5,26,0.25)_100%)]" />

      <div className="relative flex items-center justify-between gap-3 px-4 pt-3 sm:px-8 sm:pt-5 short:pt-2">
        <Link href="/" className="gh-btn" aria-label="Back to the Astrochimpz site">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Astrochimpz</span>
        </Link>
        <div className="flex items-center gap-2">
          <FeedbackButton onClick={onFeedback} label />
          <button type="button" onClick={onToggleSound} className="gh-btn" aria-label={muted ? "Sound is off. Turn on" : "Sound is on. Turn off"}>
            {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
          </button>
          {handle ? (
            <div className="gh-panel px-3 py-1.5 text-xs">
              <span className="text-white/55">Playing as </span>
              <b className="text-amber-300">{handle}</b>
            </div>
          ) : (
            // Guests play straight away; signing in puts their own name and crew on their chimp.
            // Dressed as a quiet top-bar button: the one gold button on this screen is Fight now.
            <WalletConnect
              redirectTo="/astroworld"
              label="Sign in"
              className="max-w-[16rem] text-right [&_p]:hidden [&_button]:min-h-[2.15rem]! [&_button]:rounded-[0.55rem]! [&_button]:border! [&_button]:border-[#b57bff]/60! [&_button]:bg-[linear-gradient(180deg,rgba(44,24,92,0.85),rgba(10,6,24,0.88))]! [&_button]:px-3! [&_button]:py-1.5! [&_button]:text-xs! [&_button]:text-[#e9ddff]! [&_button]:shadow-none!"
            />
          )}
        </div>
      </div>

      <div className="relative mt-auto flex w-full items-end justify-between gap-8">
        {/* a tall column on a monitor or an upright phone; two columns on a phone held sideways */}
        <div className="w-full max-w-xl px-4 pb-5 pt-8 sm:px-8 sm:pb-10 short:grid short:max-w-none short:grid-cols-[1fr_1.15fr] short:items-end short:gap-x-6 short:pb-3 short:pt-1">
          <div className="min-w-0">
            <div className="gh-label text-fuchsia-300">Astrochimpz presents · Beta</div>
            <h1 className="gh-title mt-2 text-[clamp(2.4rem,9vw,4.75rem)] italic leading-none short:mt-1 short:text-[2.5rem]">Astroworld</h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-white/75 sm:text-base short:mt-1.5 short:text-xs">
              Year 2175. The richest rock in the sector, and everyone wants a piece. Win the Arena, then make your name in the Core.
            </p>
            {/* smaller screens get the career in one line */}
            <CareerStrip className="mt-3 lg:hidden short:mt-1.5 short:flex!" />
            <div className="mt-3 hidden short:mt-2 short:block">{chimp}</div>
          </div>

          <div className="min-w-0">
            <div className="mt-6 grid gap-3 short:mt-0 short:gap-2">
              <button type="button" onClick={onFight} className={`${MODE} gh-cta border-amber-200 short:py-2.5`} autoFocus>
                <Swords className="h-8 w-8 shrink-0 short:h-6 short:w-6" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="gh-title block text-xl sm:text-2xl">Fight now</span>
                  <span className="mt-0.5 block text-xs font-semibold opacity-80">
                    Arena free-for-all · {mins} minutes · first to {ARENA_MATCH.killTarget} wins
                  </span>
                </span>
                {!touch && <kbd className="hidden rounded border border-black/30 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider opacity-70 sm:block">Enter</kbd>}
              </button>
              <button
                type="button"
                onClick={onExplore}
                className={`${MODE} border-violet-400/60 bg-[linear-gradient(180deg,rgba(44,24,92,0.9),rgba(10,6,24,0.92))] hover:border-violet-300 hover:shadow-[0_0_24px_-6px_#b57bff] short:py-2.5`}
              >
                <Compass className="h-8 w-8 shrink-0 text-violet-200 short:h-6 short:w-6" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="gh-title block text-xl text-violet-100 sm:text-2xl">Explore</span>
                  <span className="mt-0.5 block text-xs font-semibold text-white/65">The open world · the story · rover racing</span>
                </span>
              </button>
            </div>
            {note && <p className="mt-3 rounded-lg border border-amber-300/40 bg-black/50 px-3 py-2 text-[11px] leading-snug text-amber-100 short:mt-2 short:py-1.5">{note}</p>}
            <div className="mt-4 short:hidden">{chimp}</div>
            <p className="mt-4 text-[11px] leading-relaxed text-white/45 short:hidden">
              {touch ? "Left thumb moves, right thumb aims. Turn your phone sideways for a wider view." : "WASD to move, mouse to aim, click to fire. Best with headphones."} Free to play.
            </p>
          </div>
        </div>
        {/* wide screens: the career panel sits bottom right, over the world */}
        <CareerPanel className="mb-10 mr-8 hidden w-80 shrink-0 lg:block short:hidden" />
      </div>
    </div>
  );
}
