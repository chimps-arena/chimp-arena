import type { Metadata } from "next";
import Link from "next/link";
import { SOLSCAN_TOKEN_URL } from "@/lib/links";
import {
  ANNOUNCEMENT_URL,
  CHIMP_SUPPLY,
  LIQUIDITY_LOCK_URL,
  PRICE_CEILING_USD,
  SUPPLY_CHECKED,
  TEAM,
  VESTING,
  VESTING_DASHBOARD_URL,
  VESTING_TOTAL,
  contractUrl,
  millions,
  shareOfSupply,
  unlockLine,
} from "@/lib/tokenomics";

export const metadata: Metadata = {
  title: "Whitepaper",
  description:
    "Astrochimpz ($CHIMP) whitepaper: the roadmap, the team, and the tokenomics, with every vesting contract linked so you can check it on-chain.",
  alternates: { canonical: "/whitepaper" },
};

/**
 * The roadmap wording and the Governance & Revenue section are the
 * founders', ported from the astrochimpz.com marketing site (see
 * app/legal/page.tsx for why they are not rewritten). The team and the
 * locked allocations come from lib/tokenomics.ts, which holds what the
 * chain itself says: change the numbers there, after re-reading the
 * accounts, never here.
 */
const PHASES = [
  {
    name: "Token Launch",
    blurb: "$CHIMP live on Solana. Raydium liquidity. Community forms.",
    status: "Complete" as const,
  },
  {
    name: "NFT Characters",
    blurb: "Astrochimp NFTs - tradable, upgradeable, on-chain stats.",
    status: "In Progress" as const,
  },
  {
    name: "Astroworld",
    blurb: "The social hub. Player interaction, ownership, on-chain trading.",
    status: "Live · beta" as const,
  },
  {
    name: "Full Game Universe",
    blurb: "Galactic exploration. Gold. Raids. Territory defence.",
    status: "Upcoming" as const,
  },
];

const STATUS_STYLE: Record<string, string> = {
  Complete: "text-good border-good/30",
  "Live · beta": "text-good border-good/30",
  "In Progress": "text-accent border-accent/40",
  Upcoming: "text-muted border-border",
};

const link = "text-accent underline";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mono text-[11px] uppercase tracking-widest text-muted">{label}</div>
      <div className="mt-0.5 text-sm">{children}</div>
    </div>
  );
}

export default function WhitepaperPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mono mb-2 text-xs uppercase tracking-widest text-accent">Whitepaper</div>
      <h1 className="font-display text-4xl font-black sm:text-5xl md:text-6xl">
        Astrochimpz ($CHIMP)
      </h1>
      <p className="mt-3 max-w-2xl text-muted">
        A player-owned space economy on Solana. This page covers the roadmap,
        the team and the token - see{" "}
        <Link href="/legal" className={link}>
          the Legal page
        </Link>{" "}
        for the full disclaimer.
      </p>

      <section className="mt-12">
        <h2 className="font-display text-2xl font-black md:text-3xl">Roadmap</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {PHASES.map((p) => (
            <div key={p.name} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="font-display font-bold">{p.name}</div>
                <span
                  className={`chip mono shrink-0 text-[11px] ${STATUS_STYLE[p.status]}`}
                >
                  {p.status}
                </span>
              </div>
              <p className="mt-1 text-sm text-muted">{p.blurb}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted">
          Astroworld is open to play today, free and without a wallet.{" "}
          <Link href="/astroworld" className={link}>
            Play the beta
          </Link>
        </p>
      </section>

      <section id="team" className="mt-12 scroll-mt-28">
        <h2 className="font-display text-2xl font-black md:text-3xl">Team</h2>
        <p className="mt-3 max-w-2xl text-muted">
          The founding team. Each person&apos;s $CHIMP is locked in a public
          vesting contract, listed under{" "}
          <a href="#tokenomics" className={link}>
            Tokenomics
          </a>
          .
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {TEAM.map((m) => (
            <div key={m.name} className="card p-5">
              <div className="font-display text-xl font-bold">{m.name}</div>
              <div className="mono mt-1 text-xs uppercase tracking-widest text-accent">{m.role}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="tokenomics" className="mt-12 scroll-mt-28">
        <h2 className="font-display text-2xl font-black md:text-3xl">Tokenomics</h2>
        <p className="mt-3 text-muted">
          <b>Total Supply:</b> {CHIMP_SUPPLY.toLocaleString("en-US")} CHIMP
          on-chain (about 400 million), fixed. Mint authority revoked - no new
          CHIMP can ever be printed. Freeze authority revoked - wallets cannot
          be censored. Ownership renounced - the contract is on autopilot,
          enforced by Solana.{" "}
          <a href={SOLSCAN_TOKEN_URL} target="_blank" rel="noreferrer" className={link}>
            Check it on Solscan
          </a>
        </p>

        <h3 className="mt-8 font-display text-xl font-bold">Locked allocations</h3>
        <p className="mt-3 text-muted">
          {millions(VESTING_TOTAL)} CHIMP, {shareOfSupply(VESTING_TOTAL)} of
          everything in existence, sits in {VESTING.length} vesting contracts
          on Streamflow. Nobody can take tokens out ahead of the schedule
          written into each one, and every contract is public.
        </p>

        <div className="mt-5 flex flex-col gap-4">
          {VESTING.map((v) => (
            <div key={v.contract} className="card p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <span className="font-display text-lg font-bold">{v.holder}</span>
                  <span className="ml-2 text-sm text-muted">{v.role}</span>
                </div>
                <div className="mono shrink-0 text-lg font-bold text-accent">
                  {millions(v.amount)} CHIMP
                </div>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <Fact label="Share of supply">{shareOfSupply(v.amount)}</Fact>
                <Fact label="How it unlocks">{unlockLine(v)}</Fact>
                <Fact label="Started · fully unlocked by">
                  {v.started} · {v.lastUnlock}
                </Fact>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <span className="chip mono text-[11px] text-muted">
                  {v.cancellable ? "Can be cancelled by the project" : "Cannot be cancelled"}
                </span>
                <a href={contractUrl(v.contract)} target="_blank" rel="noreferrer" className={link}>
                  Verify on Streamflow
                </a>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 space-y-3 text-sm leading-relaxed text-muted">
          <p>
            <b className="text-foreground">How the weekly contracts work.</b>{" "}
            The founder&apos;s and the team&apos;s contracts release a little
            every week, and the contract itself reads $CHIMP&apos;s market
            price to decide how much. Near today&apos;s price they run at
            their slowest, which spreads each one over 10 years. The higher
            the price, the faster they release, up to a ceiling of $
            {PRICE_CEILING_USD.toFixed(2)}: at or above it a team contract
            would take 3 years in all and the founder&apos;s 7. That $
            {PRICE_CEILING_USD.toFixed(2)} is a setting inside the contract.
            It is not a forecast, a target or a promise about the price.
          </p>
          <p>
            <b className="text-foreground">Why some can be cancelled.</b> A
            team member&apos;s allocation depends on that person staying and
            contributing, so the project can cancel one of those contracts
            and take back what has not yet unlocked. The founder&apos;s and
            Astro Corp&apos;s cannot be cancelled by anyone.
          </p>
          <p>
            Read from the chain on {SUPPLY_CHECKED}.{" "}
            <a href={VESTING_DASHBOARD_URL} target="_blank" rel="noreferrer" className={link}>
              All contracts on Streamflow
            </a>{" "}
            ·{" "}
            <a href={ANNOUNCEMENT_URL} target="_blank" rel="noreferrer" className={link}>
              The announcement on X
            </a>
          </p>
        </div>

        <div className="card mt-6 p-5">
          <div className="mono text-xs uppercase tracking-widest text-accent">Liquidity</div>
          <div className="mt-1 font-display text-xl font-bold">Locked for good</div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            The Raydium liquidity pool was locked permanently on Nov 13, 2026,
            so it can&apos;t be pulled.{" "}
            <a href={LIQUIDITY_LOCK_URL} target="_blank" rel="noreferrer" className={link}>
              Proof on X
            </a>
          </p>
        </div>

        <div className="card mt-4 p-5">
          <div className="mono text-xs uppercase tracking-widest text-accent">Still to come</div>
          <div className="mt-1 font-display text-xl font-bold">The full token split</div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            The split of everything outside these contracts is being
            finalized, pending attorney review and the proper legal filings.
            It will be published here with every wallet address, so anyone
            can verify it on-chain.
          </p>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-display text-2xl font-black md:text-3xl">
          Governance & Revenue
        </h2>
        <p className="mt-3 text-muted">
          Wallet-weighted voting lets holders direct the community treasury.
          Founder and corporate wallets are excluded from voting - community
          members make the final call on funding proposals. Voting is purely
          advisory governance over the community treasury; it does not grant
          ownership, control, or management rights in the Astrochimpz
          corporation.
        </p>
        <p className="mt-3 text-muted">
          Revenue model: 1% to the Community Treasury, 2% to the Corporation,
          funding development and operations. The corporation does not
          distribute profits, dividends, or revenue to CHIMP holders. CHIMP is
          a utility and community token, not a security or equity instrument.
        </p>
      </section>
    </div>
  );
}
