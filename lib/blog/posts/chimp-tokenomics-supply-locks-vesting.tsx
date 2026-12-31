import { A, B, Facts, H2, Lead, Note, P, UL } from "@/components/blog/prose";
import { SOLSCAN_TOKEN_URL } from "@/lib/links";
import {
  CHIMP_SUPPLY,
  LIQUIDITY_LOCK_URL,
  PRICE_CEILING_USD,
  SUPPLY_CHECKED,
  VESTING,
  VESTING_DASHBOARD_URL,
  VESTING_TOTAL,
  contractUrl,
  millions,
  shareOfSupply,
  unlockLine,
} from "@/lib/tokenomics";
import type { Post } from "../types";

export const post: Post = {
  slug: "chimp-tokenomics-supply-locks-vesting",
  title: "$CHIMP tokenomics: supply, locked liquidity and team vesting you can verify",
  description:
    `The numbers behind $CHIMP, each with a link to check on-chain: about 400 million tokens, no mint authority, locked liquidity and ${VESTING_TOTAL / 1_000_000} million in vesting.`,
  tag: "$CHIMP",
  published: "2026-12-31",
  minutes: 5,
  image: {
    src: "/home/dave.webp",
    width: 900,
    height: 900,
    alt: "Dave From Dock 7, an Astrochimpz character, shouldering a heavy wrench on the docks",
    focus: "50% 22%",
  },
  token: true,
  Body,
};

const ceiling = `$${PRICE_CEILING_USD.toFixed(2)}`;

function Body() {
  return (
    <>
      <Lead>
        Anyone can say a token is safe. This page gives the numbers behind $CHIMP and, for each one, where to
        check it yourself on the Solana chain. Everything here was read from the chain on {SUPPLY_CHECKED}.
      </Lead>

      <Facts
        rows={[
          ["Supply", `${CHIMP_SUPPLY.toLocaleString("en-US")} $CHIMP (about 400 million)`],
          ["Can more be created?", "No. The mint authority is revoked"],
          ["Can a wallet be frozen?", "No. The freeze authority is revoked"],
          ["Liquidity", "Locked permanently on Nov 13, 2026"],
          [
            "In vesting contracts",
            `${millions(VESTING_TOTAL)} $CHIMP, ${shareOfSupply(VESTING_TOTAL)} of supply, in ${VESTING.length} public contracts`,
          ],
        ]}
      />

      <H2>Supply: about 400 million, and it cannot grow</H2>
      <P>
        A Solana token has a mint authority: the key that is allowed to create more of it. For $CHIMP that key has
        been removed, so the supply can never go up. The freeze authority, which would let someone lock the
        tokens in a wallet, has been removed too.
      </P>
      <P>
        Check it: open <A href={SOLSCAN_TOKEN_URL}>$CHIMP on Solscan</A> and look at the supply and at the two
        authority fields.
      </P>

      <H2>Liquidity: locked for good</H2>
      <P>
        $CHIMP trades against SOL in a Raydium pool. That pool&apos;s liquidity was locked permanently on Nov
        13, 2026, so it cannot be pulled out from under holders.{" "}
        <A href={LIQUIDITY_LOCK_URL}>The proof, posted on X</A>
      </P>

      <H2>Locked allocations: who holds what, and when it unlocks</H2>
      <P>
        The project&apos;s funding and the team&apos;s tokens sit in vesting contracts on Streamflow. A vesting
        contract holds tokens and lets them out on a fixed schedule; nobody can take them early. Each one below
        links to the contract itself.
      </P>
      <div className="mt-6 flex flex-col gap-3">
        {VESTING.map((v) => (
          <div key={v.contract} className="card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="min-w-0">
                <span className="font-display font-bold">{v.holder}</span>
                <span className="ml-2 text-sm text-muted">{v.role}</span>
              </div>
              <div className="mono shrink-0 font-bold text-accent">
                {millions(v.amount)} · {shareOfSupply(v.amount)}
              </div>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {unlockLine(v)} Started {v.started}; fully unlocked by {v.lastUnlock}.{" "}
              {v.cancellable ? "Can be cancelled by the project." : "Cannot be cancelled."}{" "}
              <A href={contractUrl(v.contract)}>Verify</A>
            </p>
          </div>
        ))}
      </div>
      <P>
        Together that is {millions(VESTING_TOTAL)} $CHIMP, {shareOfSupply(VESTING_TOTAL)} of everything in
        existence. <A href={VESTING_DASHBOARD_URL}>See all of them on Streamflow</A>
      </P>

      <H2>How the weekly contracts work</H2>
      <P>
        Astro Corp&apos;s contract is the simple kind: the same amount every month for ten years. The founder&apos;s
        and the team&apos;s are different. They release a little every week, and the contract reads
        $CHIMP&apos;s market price to decide how much.
      </P>
      <UL>
        <li>Near today&apos;s price they run at their slowest, which spreads each one over 10 years.</li>
        <li>
          The higher the price, the faster they release, up to a ceiling of {ceiling}. At or above it, a team
          contract would take 3 years in all and the founder&apos;s 7.
        </li>
        <li>They can never finish later than the dates shown above.</li>
      </UL>
      <P>
        The {ceiling} is a setting inside the contract. It is not a forecast, a target or a promise about the
        price. What the design does is tie how fast insiders receive tokens to how the token is doing: while the
        price is low, they wait longest.
      </P>

      <H2>Why three of them can be cancelled</H2>
      <P>
        A team member&apos;s allocation depends on that person staying and contributing. So the project can
        cancel a team contract and take back whatever has not unlocked yet. The founder&apos;s contract and
        Astro Corp&apos;s cannot be cancelled by anyone.
      </P>

      <H2>What is not published yet</H2>
      <P>
        The split of the tokens outside these contracts is still being finalized, pending attorney review. When it
        is settled it goes on the <A href="/whitepaper">whitepaper</A> with every wallet address. Until then we
        would rather show you less than show you a number that might change.
      </P>

      <H2>What $CHIMP is, and what it is not</H2>
      <P>
        <B>It is</B> the currency of the game: what minting a character, buying a property and renaming your
        pilot cost. <A href="/blog/how-to-buy-chimp-on-solana">How to buy $CHIMP safely</A>
      </P>
      <P>
        <B>It is not</B> a share in a company. Holding $CHIMP gives no claim on the profits, revenue or assets of
        Astrochimpz LLC, and the company does not pay dividends or distributions to holders.
      </P>

      <Note title="Read this too">
        <p>
          Nothing here is financial advice. Locks and vesting tell you what insiders can and cannot do with their
          tokens; they do not tell you what the price will do. Crypto is volatile and you can lose everything you
          put in. The full disclaimer is on the <A href="/legal">Legal page</A>.
        </p>
      </Note>
    </>
  );
}
