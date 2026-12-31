import { A, B, Facts, H2, Lead, Note, P, Steps, UL } from "@/components/blog/prose";
import { CREW_GLORY_DAILY_CAP } from "@chimp-arena/shared";
import { CREWS } from "@/lib/game/config";
import type { Post } from "../types";

export const post: Post = {
  slug: "crews-and-the-weekly-crew-race",
  title: "Crews and the weekly crew race: how to join and how scoring works",
  description:
    "Astrochimpz has four crews that race every week. Every member's mission XP and Arena Glory counts, and the winning crew flies its banners in the Arena.",
  tag: "Crews",
  published: "2026-12-31",
  minutes: 4,
  image: {
    src: "/home/alena.webp",
    width: 900,
    height: 900,
    alt: "Alena The Wrench, an Astrochimpz character, in a crew jacket on a cargo deck",
    focus: "50% 20%",
  },
  Body,
};

const names = CREWS.map((c) => c.name);
const crewList = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

function Body() {
  return (
    <>
      <Lead>
        Every Astrochimpz player can fly for one of {names.length} crews: {crewList}. Each week the crews race.
        Everything a member earns that week counts for their crew, and the crew on top flies its banners in the
        Arena for the week after.
      </Lead>

      <Facts
        rows={[
          ["Crews", crewList],
          ["Cost to join", "Free"],
          ["The week", "Monday 00:00 UTC to the next Monday"],
          ["What counts", "Mission XP and Arena Glory earned that week"],
          ["Glory limit", `${CREW_GLORY_DAILY_CAP} a day for each member`],
          ["The prize", "Your crew's banners in the Arena for a week. Standing only"],
        ]}
      />

      <H2>How to join</H2>
      <Steps>
        <li>Sign in. A wallet account counts for a crew; a guest account can play but does not.</li>
        <li>
          Open <A href="/crews">Crews</A> and read the four.
        </li>
        <li>Press join on the one you want.</li>
      </Steps>
      <P>
        <B>You choose once.</B> Crew changes are locked to keep the rivalry honest, so there is no switching to
        whoever is winning. Pick the one you want to be seen with.
      </P>

      <H2>How the week is scored</H2>
      <P>A crew&apos;s score for the week is the sum of what its members earned in it:</P>
      <UL>
        <li>
          <B>Mission XP.</B> The four daily missions each pay XP once a day. A streak adds to it: 3% more for
          every day in a row, up to 30%.
        </li>
        <li>
          <B>Arena Glory.</B> What you earn in <A href="/astroworld">Astroworld</A> matches and daily
          challenges, up to {CREW_GLORY_DAILY_CAP} a day for each member.
        </li>
      </UL>
      <P>
        The limit on Glory is there on purpose. Arena matches can be played all day, and without a limit one
        player with a free afternoon would outscore a whole crew&apos;s week of missions. With it, a crew wins by
        having many members turn up. Your own Glory, rank and place on the Arena board are not limited, only
        what counts for the crew.
      </P>
      <P>If two crews finish level, the one with more members who scored that week is ahead.</P>

      <H2>What the winning crew gets</H2>
      <P>
        Its banners fly in the Arena for the whole of the next week, where every fighter sees them. That is all,
        and it is meant to be: the race is for standing. It pays nothing.
      </P>

      <H2>The quickest ways to help your crew</H2>
      <UL>
        <li>Play your daily missions every day. They are short, and the streak bonus grows for eleven days.</li>
        <li>
          Play the Arena until you have {CREW_GLORY_DAILY_CAP} Glory for the day. That is about two good matches.{" "}
          <A href="/blog/how-to-play-astroworld-arena">How Glory is scored</A>
        </li>
        <li>Finish the day&apos;s three Arena challenges. Each adds 60 to 80 Glory.</li>
        <li>Bring a friend into your crew. More members turning up beats one member playing more.</li>
      </UL>

      <H2>Where to watch the race</H2>
      <P>
        The <A href="/leaderboard">leaderboards</A> show this week&apos;s race, each crew&apos;s all-time XP, the
        top players, and the top Arena fighters.
      </P>

      <Note title="Small print">
        <p>
          Guest accounts do not count toward a crew. The small welcome-back gift of XP you get for visiting does
          not count either: only XP and Glory you earn by playing.
        </p>
      </Note>
    </>
  );
}
