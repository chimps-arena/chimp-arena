import Link from "next/link";
import type { ReactNode } from "react";
import { ARENA_MATCH, ARENA_RANKS } from "@chimp-arena/shared";

/**
 * What the game is, in words. The game itself is a picture: without this the
 * page gave a search engine two words to read ("Loading the game").
 *
 * It is the body of the loading screen (page.tsx), so a player reads it while
 * the game downloads, and it stays in the page once the game is drawn over it.
 * Written on the server: it costs the game's download nothing.
 *
 * Same writing rules as the blog (lib/blog/types.ts): only what is live
 * today, no promise of earnings or price, numbers from the game's own code.
 */

const minutes = ARENA_MATCH.liveMs / 60_000;

const CONTROLS: [label: string, keys: string][] = [
  ["Move", "W A S D"],
  ["Aim", "Mouse"],
  ["Fire", "Left click"],
  ["Aim down sights", "Right click"],
  ["Sprint", "Shift"],
  ["Jump", "Space"],
  ["Crouch", "C"],
  ["Reload", "R"],
  ["Scores", "Tab"],
];

const MORE: [href: string, label: string][] = [
  ["/blog/how-to-play-astroworld-arena", "How to play Astroworld: the full guide"],
  ["/blog/what-is-astrochimpz", "What is Astrochimpz?"],
  ["/blog/crews-and-the-weekly-crew-race", "Crews and the weekly crew race"],
  ["/leaderboard", "Leaderboards"],
];

function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-8 font-display text-xl font-black leading-tight text-white">{children}</h2>;
}

function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-sm leading-relaxed text-white/75">{children}</p>;
}

export function AstroworldIntro() {
  return (
    // The one part of the loading screen that scrolls. `starting:` fades the words in a moment
    // after they are first drawn, so a visit where the game is up at once shows no flash of text.
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <article className="mx-auto w-full max-w-2xl px-5 pb-12 pt-6 transition-opacity delay-200 duration-300 motion-reduce:transition-none sm:pt-10 starting:opacity-0">
        <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-violet-300">Beta · Free to play · In your browser</p>
        <h1 className="mt-2 font-display text-3xl font-black leading-tight text-white sm:text-4xl">
          Astroworld: the Astrochimpz multiplayer game
        </h1>
        <p className="mt-4 text-base leading-relaxed text-white/85">
          Astroworld is the live 3D multiplayer game of the Astrochimpz. It is in beta and free to play. It runs in
          your browser, with nothing to download and no wallet needed to start.
        </p>

        <H2>Two ways to play</H2>
        <ul className="mt-3 space-y-3 text-sm leading-relaxed text-white/75">
          <li>
            <b className="font-semibold text-white">Fight now</b> puts you straight into an Arena match: a
            free-for-all with up to {ARENA_MATCH.maxFighters} fighters. A match lasts {minutes} minutes, or ends
            early when someone reaches {ARENA_MATCH.killTarget} kills. Bots fill empty places, so there is always
            a match to join.
          </li>
          <li>
            <b className="font-semibold text-white">Explore</b> opens the world: the Core city, a four-chapter
            story, rovers to drive, and flights out to the Belt, Lunar Rim and Helios Docks.
          </li>
        </ul>

        <H2>Controls</H2>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          {CONTROLS.map(([label, keys]) => (
            <div key={label} className="min-w-0 border-l-2 border-violet-400/40 pl-3">
              <dt className="text-[11px] uppercase tracking-widest text-white/50">{label}</dt>
              <dd className="mt-0.5 text-sm font-semibold text-white">{keys}</dd>
            </div>
          ))}
        </dl>
        <P>
          On a phone, the left thumb moves and the right thumb aims. Turn the phone sideways for a wider view. A
          computer with a mouse gives the smoothest game today.
        </P>

        <H2>Glory and ranks</H2>
        <P>
          Every Arena match you finish with at least one kill adds to your Glory, the Arena&apos;s score. Your
          total Glory sets your rank, from {ARENA_RANKS[0].name} up to {ARENA_RANKS[ARENA_RANKS.length - 1].name}.
          Glory is for rank only: it buys nothing, pays nothing and cannot be traded.
        </P>
        <P>
          Sign in with a wallet and your Glory is kept with your account, and you appear on the leaderboards. If
          you are in a crew, it also counts for your crew in the weekly race.
        </P>

        <H2>Read more</H2>
        <ul className="mt-3 space-y-2 text-sm">
          {MORE.map(([href, label]) => (
            <li key={href}>
              {/* Not fetched ahead: while this screen is up the line belongs to the game's download. */}
              <Link
                href={href}
                prefetch={false}
                className="text-violet-300 underline decoration-violet-300/40 underline-offset-2 hover:decoration-violet-300"
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </article>
    </div>
  );
}
