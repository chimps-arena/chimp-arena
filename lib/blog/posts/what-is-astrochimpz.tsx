import { A, B, H2, Lead, Note, P, Steps, UL } from "@/components/blog/prose";
import { MINT_PRICE_CHIMP, RENAME_PRICE_CHIMP } from "@/lib/chain/mint-config";
import type { Post } from "../types";

export const post: Post = {
  slug: "what-is-astrochimpz",
  title: "What is Astrochimpz? A plain guide to the space game on Solana",
  description:
    "Astrochimpz is a free browser game on Solana: a live 3D world, daily missions, crews, NFT characters and the $CHIMP token. Here is what you can do today.",
  tag: "Start here",
  published: "2026-12-31",
  minutes: 5,
  image: {
    src: "/home/astroworld-core.webp",
    width: 1920,
    height: 950,
    alt: "A view inside Astroworld: the Chimp Arena Cantina in the Core, with a ringed planet in the sky",
    focus: "70% 60%",
  },
  Body,
};

function Body() {
  return (
    <>
      <Lead>
        Astrochimpz is a space game you play in your browser. It is set in the year 2175 on the richest rock in the
        sector, and you play a chimp out to make a name there. It is free to play and you do not need a crypto
        wallet to start. The game&apos;s currency, $CHIMP, is a token on Solana, and the characters and properties
        are NFTs that sit in your own wallet.
      </Lead>

      <H2>What you can do today</H2>
      <UL>
        <li>
          <B>Play Astroworld.</B> The live 3D multiplayer game, in beta. Press Fight now for a four-minute Arena
          match, or Explore to walk the Core, follow the story and race a rover.{" "}
          <A href="/blog/how-to-play-astroworld-arena">How to play Astroworld</A>
        </li>
        <li>
          <B>Run daily missions.</B> Four short games: Reflex Check, Jungle Intel, Astro Run and Debris Field. Each
          pays XP once a day. XP raises your level and keeps your streak going.
        </li>
        <li>
          <B>Join a crew.</B> There are four. Every week they race, and your play counts for yours.{" "}
          <A href="/blog/crews-and-the-weekly-crew-race">How the crew race works</A>
        </li>
        <li>
          <B>Mint an Astrochimp.</B> 47 characters across three tiers, each an NFT.{" "}
          <A href="/blog/astrochimp-nfts-explained">Astrochimp NFTs explained</A>
        </li>
        <li>
          <B>Own property.</B> Property NFTs in the Astroworld Core, the Belt, Lunar Rim and Helios Docks. In
          Astroworld a property you own carries your name. <A href="/market">See the property market</A>
        </li>
        <li>
          <B>Climb the boards.</B> Crews, players and Arena fighters each have a{" "}
          <A href="/leaderboard">leaderboard</A>.
        </li>
      </UL>

      <H2>Do I need a wallet or crypto to play?</H2>
      <P>
        No. Astroworld opens and plays with no wallet and no account. For the daily missions you can press Play as
        guest and get a throwaway account on the spot.
      </P>
      <P>
        Signing in with a wallet adds three things: your progress is kept with your account instead of on one
        device, your name goes on the leaderboards, and your play counts for your crew. Guest accounts can play
        but are not ranked. The site signs in with Phantom, Solflare and Jupiter, and it takes one free signature,
        not a transaction.
      </P>

      <H2>What is $CHIMP used for?</H2>
      <P>
        $CHIMP is what things cost inside the game. Minting an Astrochimp costs{" "}
        {MINT_PRICE_CHIMP.toLocaleString("en-US")} $CHIMP. Properties are priced in $CHIMP. Changing your pilot
        name is free for your first three days and {RENAME_PRICE_CHIMP} $CHIMP after that.
      </P>
      <P>
        There are about 400 million $CHIMP and no more can ever be made.{" "}
        <A href="/blog/chimp-tokenomics-supply-locks-vesting">The tokenomics, with links to check each number</A>
      </P>

      <H2>Is it play-to-earn?</H2>
      <P>
        No. Nothing you earn by playing turns into tokens or money. XP sets your level and your crew&apos;s score.
        Glory, from the Arena, is for rank and bragging rights. Gold is earned in missions and stays in the game.
        You play because it is fun and to put your crew on top.
      </P>

      <H2>What is still being built</H2>
      <P>We would rather tell you than let you find out. None of these has a date yet:</P>
      <UL>
        <li>Mining. The Deep Core mission is closed while it is rebuilt.</li>
        <li>Working shops, foundries and docks on the properties players own.</li>
        <li>A player-run economy, items made by creators, and rovers and spaceships to own.</li>
        <li>Playing Astroworld as the exact NFT you hold. During the beta every character is free to wear.</li>
        <li>A community treasury that holders vote on.</li>
      </UL>

      <H2>Where to start</H2>
      <Steps>
        <li>
          Open <A href="/astroworld">Astroworld</A> and press Fight now. It drops you straight into a match.
        </li>
        <li>Sign in with a wallet when you want your progress kept and your name on the board.</li>
        <li>Pick a crew. You choose once, so read the four before you press.</li>
      </Steps>

      <Note title="Good to know">
        <p>
          Astroworld is a beta. It runs best on a computer today; phones have touch controls and are still being
          tuned. If something breaks, the Feedback button inside the game reaches the team directly.
        </p>
      </Note>
    </>
  );
}
