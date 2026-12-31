import { A, B, Facts, H2, Lead, Note, P, Steps, UL } from "@/components/blog/prose";
import { MINT_PRICE_CHIMP } from "@/lib/chain/mint-config";
import type { Post } from "../types";

export const post: Post = {
  slug: "astrochimp-nfts-explained",
  title: "Astrochimp NFTs explained: 47 characters, three tiers and the bonus draw",
  description:
    "How minting an Astrochimp works: the price, the odds of a Common or a Rare, the bonus draw for a One of One that you can verify, and what owning one gets you.",
  tag: "NFTs",
  published: "2026-12-31",
  minutes: 5,
  image: {
    src: "/home/tommy.webp",
    width: 900,
    height: 900,
    alt: "Kill Boy Tommy, a One of One Astrochimp, in a long coat holding a rifle",
    focus: "50% 20%",
  },
  token: true,
  Body,
};

function Body() {
  return (
    <>
      <Lead>
        An Astrochimp is a character from the Astrochimpz game, minted as an NFT on Solana. There are 47
        characters in three tiers: 21 Common, 21 Rare and 5 One of One. A mint costs{" "}
        {MINT_PRICE_CHIMP.toLocaleString("en-US")} $CHIMP, and which character you get is a random draw.
      </Lead>

      <Facts
        rows={[
          ["Price", `${MINT_PRICE_CHIMP.toLocaleString("en-US")} $CHIMP, plus a few thousandths of a SOL in fees`],
          ["What you get", "One Astrochimp NFT, in your own wallet"],
          ["Odds", "85 in 100 mints are Common, 15 in 100 are Rare"],
          ["One of One", "Not in the mint. Given out by the bonus draw"],
          ["Resale royalty", "3%"],
          ["Network", "Solana"],
        ]}
      />

      <H2>The three tiers</H2>
      <UL>
        <li>
          <B>Common (21 characters).</B> The working chimps of the sector: Alena The Wrench, Castro, Big Trader
          Joe, Dave From Dock 7, Death the bounty hunter, and the two pets, Astrodog and Astrokitty, among them.
        </li>
        <li>
          <B>Rare (21 characters).</B> The names people know: Deezy Chimp, Caesar, Rambo, Aria, Lady Winter, Lord
          Julian and the rest.
        </li>
        <li>
          <B>One of One (5 characters).</B> Cleopatra, Dex, Kill Boy Tommy, Lex and Napoleon. You cannot mint
          these. They are won.
        </li>
      </UL>
      <P>
        The whole roster, with art, is on the <A href="/">homepage</A> and the <A href="/mint">mint page</A>.
      </P>

      <H2>How a mint works</H2>
      <Steps>
        <li>
          Open the <A href="/mint">mint page</A> and connect a Solana wallet that holds{" "}
          {MINT_PRICE_CHIMP.toLocaleString("en-US")} $CHIMP and a little SOL.{" "}
          <A href="/blog/how-to-buy-chimp-on-solana">How to get $CHIMP</A>
        </li>
        <li>Press mint and approve the one transaction in your wallet. It is on mainnet and cannot be undone.</li>
        <li>
          The draw decides your tier and your character, at the odds above. The price is the same whatever you
          get, and you cannot choose.
        </li>
        <li>The NFT arrives in your wallet in that same transaction.</li>
      </Steps>
      <P>
        The mint bay can pause from time to time. When it does, the page says so and nothing can be bought until
        it reopens.
      </P>

      <H2>The bonus draw for a One of One</H2>
      <P>
        Mints are counted in blocks of 1,000. When a block fills, one Astrochimp from that block is drawn, and
        whoever holds it at that moment is sent a One of One, free.
      </P>
      <P>
        That draw is built so that nobody can know the winner in advance, us included, and so that you can check
        the result yourself:
      </P>
      <UL>
        <li>Before a block opens, we publish the fingerprint of a secret. The secret itself stays sealed.</li>
        <li>
          When the last mint of the block lands, the secret is mixed with the Solana blockhash of that mint, a
          value that did not exist until that moment.
        </li>
        <li>
          After the draw the secret is published, so anyone can recompute the winner and confirm the fingerprint
          matched all along.
        </li>
      </UL>
      <P>
        The <A href="/fairness">Fairness page</A> shows the block in play, which mint numbers are in its draw,
        and every past result with the steps to verify it.
      </P>
      <P>
        To be exact about the two draws: the character you get from a mint is picked at random by our server at
        the stated odds. The bonus draw is the one you can verify from start to finish.
      </P>

      <H2>What owning one gets you today</H2>
      <UL>
        <li>
          <B>It is yours.</B> The NFT sits in your wallet, not on our servers, and you can sell or send it. A 3%
          royalty applies on marketplaces that honour it.
        </li>
        <li>
          <B>A place in the bonus draw</B> for the block it was minted in. The Fairness page lists the mint
          numbers in each draw.
        </li>
        <li>
          <B>In the game:</B> not yet a difference. During the Astroworld beta every character is free for
          everyone to wear. The plan is that later you play as the ones you hold.
        </li>
      </UL>

      <Note title="Before you mint">
        <p>
          A mint is a paid random draw. You are not guaranteed any tier or any character, and an NFT can be worth
          less than you paid or nothing at all.
        </p>
        <p>
          Owning one gives you a personal, non-commercial licence to the art, not the rights to the character,
          and no promise of income or of any particular feature. The{" "}
          <A href="/legal/mint-license">NFT Mint &amp; License Terms</A> have the detail.
        </p>
      </Note>
    </>
  );
}
