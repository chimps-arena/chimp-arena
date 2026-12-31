import { A, B, Facts, H2, Lead, Note, P, UL } from "@/components/blog/prose";
import {
  ARENA_MATCH,
  ARENA_RANKS,
  CREW_GLORY_DAILY_CAP,
  GLORY,
  HEADSHOT_DAMAGE,
  MAX_HP,
  SHOT_DAMAGE,
} from "@chimp-arena/shared";
import type { Post } from "../types";

export const post: Post = {
  slug: "how-to-play-astroworld-arena",
  title: "How to play Astroworld: Arena matches, Glory ranks and daily challenges",
  description:
    "A beginner's guide to Astroworld, the free 3D multiplayer game: controls, how a four-minute Arena match works, how Glory is scored, ranks and daily challenges.",
  tag: "How to play",
  published: "2026-12-31",
  minutes: 6,
  image: {
    src: "/home/rambo.webp",
    width: 900,
    height: 900,
    alt: "Rambo, an Astrochimpz fighter, standing under spotlights between two Astrocorp banners",
    focus: "50% 22%",
  },
  Body,
};

const minutes = ARENA_MATCH.liveMs / 60_000;

function Body() {
  return (
    <>
      <Lead>
        Astroworld is the live 3D game of the Astrochimpz. It is in beta, free, and runs in your browser with no
        wallet and no download. The start screen has two buttons: Fight now puts you in an Arena match, and
        Explore opens the world. This guide covers both, starting with the fight.
      </Lead>

      <H2>Getting in</H2>
      <P>
        Open <A href="/astroworld">Astroworld</A>, choose your chimp and press Fight now. During the beta every
        character is free to wear. The first visit downloads the game, which can take a minute on a slow
        connection; after that it starts quickly.
      </P>
      <P>
        A computer with a mouse gives the smoothest game today. Phones work with touch controls and are still
        being tuned.
      </P>

      <H2>Controls</H2>
      <Facts
        rows={[
          ["Move", "W A S D"],
          ["Aim", "Mouse"],
          ["Fire", "Left click"],
          ["Aim down sights", "Right click"],
          ["Sprint", "Shift"],
          ["Jump", "Space"],
          ["Crouch", "C"],
          ["Reload", "R"],
          ["Scores", "Tab"],
          ["Leave the match", "L"],
          ["On a phone", "Left thumb moves, right thumb aims. Turn the phone sideways for a wider view."],
        ]}
      />

      <H2>How an Arena match works</H2>
      <UL>
        <li>
          It is a free-for-all: everyone against everyone, up to {ARENA_MATCH.maxFighters} fighters in the ring.
        </li>
        <li>
          A match lasts {minutes} minutes, or ends early when someone reaches {ARENA_MATCH.killTarget} kills. If
          two fighters are level, the one who died less wins.
        </li>
        <li>
          There is a {ARENA_MATCH.countdownMs / 1000}-second countdown first, and you are back in the fight{" "}
          {ARENA_MATCH.respawnMs / 1000} seconds after you go down.
        </li>
        <li>
          You have {MAX_HP} health. A body shot takes {SHOT_DAMAGE} and a headshot takes {HEADSHOT_DAMAGE}, so{" "}
          {Math.ceil(MAX_HP / HEADSHOT_DAMAGE)} headshots or {Math.ceil(MAX_HP / SHOT_DAMAGE)} body shots finish a
          fighter.
        </li>
        <li>
          Bots fill empty places so there is always a match to join. A bot is always marked as a bot, and it
          gives up its place when a real player arrives.
        </li>
        <li>Entry is free and there are no prizes. You can also take a seat and watch.</li>
      </UL>

      <H2>How Glory is scored</H2>
      <P>
        Glory is the Arena&apos;s score. You earn it in every match you finish with at least one kill. Standing
        still in the ring earns nothing.
      </P>
      <Facts
        rows={[
          ["Each kill", `${GLORY.perKill} Glory`],
          ["Headshot kill", `${GLORY.perHeadshot} more`],
          ["3 kills in a row", `${GLORY.streak3} Glory`],
          ["5 kills in a row", `${GLORY.streak5} Glory (instead of the ${GLORY.streak3})`],
          [
            "1st, 2nd, 3rd place",
            `${GLORY.place[0]}, ${GLORY.place[1]} and ${GLORY.place[2]} Glory, in a ring of four or more`,
          ],
          ["Finishing the match", `${GLORY.finish} Glory`],
        ]}
      />
      <P>
        An example: you win a six-fighter match with 12 kills, 4 of them headshots, and a best run of 5 in a row.
        That is 120 for the kills, 20 for the headshots, 35 for the streak, 60 for first place and 20 for
        finishing: 255 Glory.
      </P>

      <H2>The seven ranks</H2>
      <P>Your total Glory sets your rank. The first comes in a match or two; the last takes real time.</P>
      <Facts rows={ARENA_RANKS.map((r) => [r.name, r.at === 0 ? "Where everyone starts" : `${r.at.toLocaleString("en-US")} Glory`])} />

      <H2>Daily challenges</H2>
      <P>
        Every day there are three challenges, the same three for every player, and they change at midnight UTC.
        Each one pays between 60 and 80 Glory on top of what your matches earn. They are things like:
      </P>
      <UL>
        <li>Win a match.</li>
        <li>Get 25 kills over the day.</li>
        <li>Land 5 headshot kills.</li>
        <li>Get 12 kills in one match.</li>
        <li>Finish a match with 3 deaths or fewer.</li>
      </UL>

      <H2>Keeping your progress</H2>
      <P>
        If you are not signed in, your Glory is kept on the device you are playing on. Sign in with a wallet and
        it is kept with your account, and you appear on the Arena board of the{" "}
        <A href="/leaderboard">leaderboards</A>. Only wallet players are ranked there.
      </P>
      <P>
        Signed in and in a crew, your Glory also counts for your crew in the weekly race, up to{" "}
        {CREW_GLORY_DAILY_CAP} a day. <A href="/blog/crews-and-the-weekly-crew-race">How the crew race works</A>
      </P>

      <H2>Explore: the world outside the ring</H2>
      <P>
        Explore drops you in the Core, the city at the centre of Astroworld. There are no weapons inside the Core;
        the fighting is in the Arena and out in the districts. From the Core you can:
      </P>
      <UL>
        <li>
          <B>Follow the story.</B> Four chapters, starting with a report to Castro and ending in a rover race.
        </li>
        <li>
          <B>Travel.</B> Fly out to the Belt, Lunar Rim and Helios Docks, and find landmarks like the Starliner
          Wreck and the Crystal Garden.
        </li>
        <li>
          <B>Drive.</B> Press F for a rover, and try to beat two minutes in the Grand Prix.
        </li>
        <li>
          <B>Talk to people.</B> Press E near a character. Six venues in the Core each give a stamp for your
          Core Passport.
        </li>
      </UL>
      <P>Outside the ring the extra keys are E to talk or use, F for the rover, M for the map and V for the camera.</P>

      <Note title="What Glory is not">
        <p>
          Glory is for rank and bragging rights only. It buys nothing and pays nothing, and it cannot be traded.
        </p>
      </Note>
    </>
  );
}
