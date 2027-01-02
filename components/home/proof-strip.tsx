"use client";

import { useEffect, useState } from "react";
import { SOLSCAN_TOKEN_URL, SOCIAL_LINKS } from "@/lib/links";
import { Lamp, SectionHeader, tint } from "@/components/hud";
import { Reveal } from "@/components/reveal";

/**
 * Social proof for the homepage (devlog #9). Two rules keep it honest:
 *   1. Every number is a live row count from /api/site-stats.
 *   2. Every receipt links to where anyone can check it.
 */

interface SiteStats {
  available: true;
  astrochimpsMinted: number;
  propertiesSold: number;
  gamesPlayed: number;
  walletPlayers: number;
}

const X_URL = SOCIAL_LINKS.find((s) => s.name === "X")!.href;

/** Things anyone can verify on-chain or on our X - the receipts. */
const RECEIPTS = [
  {
    title: "Liquidity locked for good",
    blurb: "The Raydium pool was locked permanently on Nov 13, 2026. It can't be pulled.",
    href: "https://x.com/Astrochimpz/status/2121126329558929521",
    cta: "Proof on X",
  },
  {
    title: "Fixed supply, no admin keys",
    // About 400 million on-chain (lib/tokenomics.ts). It said "1 billion" until 2026-12-31; the mint account holds 399,999,717.
    blurb: "About 400 million $CHIMP, fixed. Mint and freeze authority revoked, ownership renounced. Check it on Solscan.",
    href: SOLSCAN_TOKEN_URL,
    cta: "View on Solscan",
  },
  {
    title: "Building in public",
    blurb: "Follow progress as it happens and talk to the team directly.",
    href: X_URL,
    cta: "Follow on X",
  },
];

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

export function ProofStrip() {
  const [stats, setStats] = useState<SiteStats | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/site-stats")
      .then((r) => r.json())
      .then((d) => {
        if (active && d?.available) setStats(d as SiteStats);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const tiles = stats
    ? [
        { label: "Astrochimps minted", value: stats.astrochimpsMinted, color: "var(--accent-violet)" },
        { label: "Properties owned by players", value: stats.propertiesSold, color: "var(--accent-3)" },
        { label: "Missions played", value: stats.gamesPlayed, color: "var(--hud-cyan)" },
        { label: "Wallets signed in", value: stats.walletPlayers, color: "var(--good)" },
      ]
    : null;

  return (
    <section className="flex flex-col gap-6">
      <Reveal>
        <SectionHeader title="Live on Solana" aside="real numbers" />
      </Reveal>

      {/* live counts - hidden entirely if the stats call fails, never faked */}
      {tiles && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {tiles.map((t, i) => (
            <Reveal key={t.label} delay={i * 0.06}>
              <div className="hud-panel h-full p-5" style={tint(t.color)}>
                <div className="hud-value text-3xl sm:text-4xl" style={{ color: t.color }}>
                  {fmt(t.value)}
                </div>
                <div className="hud-label mt-2 flex items-center gap-2">
                  <Lamp color={t.color} live /> {t.label}
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {RECEIPTS.map((r, i) => (
          <Reveal key={r.title} delay={i * 0.08}>
            <a
              href={r.href}
              target="_blank"
              rel="noopener noreferrer"
              className="hud-panel group flex h-full items-center justify-between gap-3 p-4 transition duration-200 hover:-translate-y-1"
              title={r.blurb}
              style={tint("var(--good)")}
            >
              <div className="min-w-0 text-sm font-bold uppercase tracking-wider">{r.title}</div>
              <span className="hud-label shrink-0 !text-[color:var(--gold)] group-hover:underline">
                {r.cta} ▸
              </span>
            </a>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
