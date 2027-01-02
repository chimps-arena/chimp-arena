import { A, B, Code, Facts, H2, Lead, Note, P, Steps, UL } from "@/components/blog/prose";
import { CHIMP_MINT, MINT_PRICE_CHIMP, RENAME_PRICE_CHIMP } from "@/lib/chain/mint-config";
import { BUY_CHIMP_URL, CHART_URL, SOLSCAN_TOKEN_URL } from "@/lib/links";
import type { Post } from "../types";

export const post: Post = {
  slug: "how-to-buy-chimp-on-solana",
  title: "How to buy $CHIMP on Solana, and make sure it is the real one",
  description:
    "Several tokens use the CHIMP ticker. Here is the real Astrochimpz $CHIMP contract address, how to swap SOL for it on Raydium, and what it is used for.",
  tag: "$CHIMP",
  published: "2026-12-31",
  minutes: 4,
  image: {
    src: "/home/joe.webp",
    width: 900,
    height: 900,
    alt: "Big Trader Joe, an Astrochimpz character, reading a ledger in front of market screens",
    focus: "50% 25%",
  },
  token: true,
  Body,
};

function Body() {
  return (
    <>
      <Lead>
        The short version: $CHIMP, the token of the Astrochimpz game, lives on Solana and trades against SOL on
        Raydium. Use the Buy $CHIMP button on this site, and before you swap, check that the contract address on
        your screen is the one below. Other tokens share the name.
      </Lead>

      <Facts
        rows={[
          ["Token", "Astrochimpz ($CHIMP)"],
          ["Network", "Solana"],
          ["Contract address", <Code key="ca">{CHIMP_MINT}</Code>],
          ["Where it trades", <A key="buy" href={BUY_CHIMP_URL}>Raydium, against SOL</A>],
          ["Chart", <A key="chart" href={CHART_URL}>DexTools</A>],
          ["Explorer", <A key="scan" href={SOLSCAN_TOKEN_URL}>Solscan</A>],
        ]}
      />

      <H2>First: check the address, not the name</H2>
      <P>
        Type CHIMP into a wallet or a trading screen and you will find several tokens with that ticker that have
        nothing to do with this game. On Solana anyone can give a token any name and any ticker. The one thing
        that cannot be copied is the contract address.
      </P>
      <P>
        The real address is in the table above and at the foot of every page of this site, with a button to copy
        it. If the address on your screen is different by even one character, it is a different token.
      </P>

      <H2>How to buy, step by step</H2>
      <Steps>
        <li>
          <B>Get a Solana wallet.</B> Phantom, Solflare and Jupiter all work, and they are the three this site
          signs in with. Write your recovery phrase on paper and never type it into a website or give it to
          anyone. We never ask for it.
        </li>
        <li>
          <B>Put some SOL in it.</B> Buy SOL wherever you normally buy crypto and send it to your wallet&apos;s
          address on the Solana network. Send a little more than you plan to swap: every action on Solana costs
          a small fee in SOL.
        </li>
        <li>
          <B>Open the swap from this site.</B> Press <A href={BUY_CHIMP_URL}>Buy $CHIMP</A>, at the top and
          bottom of every page. It opens Raydium with SOL to $CHIMP already chosen.
        </li>
        <li>
          <B>Check the address.</B> Open the token&apos;s details on the swap screen and compare the address with
          the one above.
        </li>
        <li>
          <B>Swap.</B> Enter how much SOL to swap, read the amount of $CHIMP you will get, and approve it in your
          wallet. The $CHIMP shows in your wallet a few seconds later.
        </li>
      </Steps>

      <H2>What $CHIMP is used for</H2>
      <UL>
        <li>
          <B>Minting an Astrochimp:</B> {MINT_PRICE_CHIMP.toLocaleString("en-US")} $CHIMP for each character NFT.{" "}
          <A href="/blog/astrochimp-nfts-explained">How minting works</A>
        </li>
        <li>
          <B>Buying property:</B> the property NFTs on the <A href="/market">market</A> are priced in $CHIMP.
        </li>
        <li>
          <B>Renaming your pilot:</B> free for your first three days, {RENAME_PRICE_CHIMP} $CHIMP after that.
        </li>
      </UL>
      <P>Each of those also needs a little SOL in the same wallet for the network fee.</P>

      <H2>You do not need $CHIMP to play</H2>
      <P>
        <A href="/astroworld">Astroworld</A> and the daily missions are free, and you can play as a guest with no
        wallet at all. $CHIMP is for the things above.
      </P>

      <H2>Checking the token yourself</H2>
      <P>
        On <A href={SOLSCAN_TOKEN_URL}>the token&apos;s Solscan page</A> you can see the supply, about 400
        million, and that the mint and freeze authorities are both empty: nobody can create more $CHIMP or freeze
        a wallet. The liquidity pool is locked for good, and close to half the supply sits in public vesting
        contracts. <A href="/blog/chimp-tokenomics-supply-locks-vesting">The full tokenomics, with links</A>
      </P>

      <Note title="Before you buy">
        <p>
          This page explains how, not whether. It is not financial advice. Crypto prices move a long way in both
          directions and you can lose everything you put in, so never use money you cannot afford to lose.
        </p>
        <p>
          $CHIMP is a token for use in the game. It is not a share in a company and comes with no promise of
          profit. The full terms are on the <A href="/legal">Legal page</A>.
        </p>
      </Note>
    </>
  );
}
