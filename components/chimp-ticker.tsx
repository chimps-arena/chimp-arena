"use client";

import { useEffect, useState } from "react";
import { CHIMP_MINT } from "@/lib/chain/mint-config";
import { shortWallet } from "@/lib/format";
import { BUY_CHIMP_URL, SOLSCAN_TOKEN_URL } from "@/lib/links";

interface StatsOk {
  available: true;
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
}
type Stats = StatsOk | { available: false };

function fmtUsd(n: number | null, opts?: Intl.NumberFormatOptions): string {
  if (n == null) return "—";
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 1 ? 6 : 2,
    ...opts,
  });
}

function fmtCompact(n: number | null): string {
  if (n == null) return "—";
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  });
}

/**
 * Live $CHIMP market ticker for the homepage hero - mirrors the stat strip
 * on the astrochimpz.com marketing site being replaced (price, market cap,
 * 24h volume, liquidity) plus a copyable contract address, so that real,
 * trust-building data isn't lost in the migration.
 */
export function ChimpTicker() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/chimp-stats")
      .then((r) => r.json())
      .then((d: Stats) => {
        if (active) setStats(d);
      })
      .catch(() => {
        if (active) setStats({ available: false });
      });
    return () => {
      active = false;
    };
  }, []);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(CHIMP_MINT);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard can be unavailable (e.g. insecure context) - not worth surfacing an error for
    }
  }

  const ok = stats?.available ? stats : null;

  return (
    <div
      className="hud-panel flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4"
    >
      <Stat label="Price" value={ok ? fmtUsd(ok.priceUsd) : "—"} highlight />
      <Stat label="Market Cap" value={ok ? fmtCompact(ok.marketCapUsd) : "—"} />
      <Stat label="24h Volume" value={ok ? fmtCompact(ok.volume24hUsd) : "—"} />
      <Stat label="Liquidity" value={ok ? fmtCompact(ok.liquidityUsd) : "—"} />

      <div className="ml-auto flex flex-wrap items-center gap-2 text-[11px]">
        <button
          type="button"
          onClick={copyAddress}
          className="hud-tag transition hover:text-foreground"
          title={CHIMP_MINT}
        >
          {copied ? "Copied!" : shortWallet(CHIMP_MINT, 6, 6)}
        </button>
        <a
          href={SOLSCAN_TOKEN_URL}
          target="_blank"
          rel="noreferrer"
          className="hud-tag transition hover:text-foreground"
        >
          Solscan
        </a>
        <a
          href={BUY_CHIMP_URL}
          target="_blank"
          rel="noreferrer"
          className="hud-btn !px-3 !py-1.5 !text-[0.7rem]"
        >
          Swap ▸
        </a>
      </div>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="min-w-[5.5rem]">
      <div className="hud-label">{label}</div>
      <div
        className="hud-value mt-1 text-lg"
        style={{ color: highlight ? "var(--gold)" : "var(--foreground)" }}
      >
        {value}
      </div>
    </div>
  );
}
