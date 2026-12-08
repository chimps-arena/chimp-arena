"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Lamp, SectionHeader, tint } from "@/components/hud";
import { SITE_ORIGIN } from "@/lib/site";
import { TOKEN_SYMBOL } from "@/lib/game/economy";
import type { AffiliateSummary } from "@/lib/affiliate-server";

const chimp = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** Safu Bank's affiliate panel (dev log #21): the player's link and what it has earned. */
export function AffiliatePanel({ refCode }: { refCode: string | null }) {
  const [data, setData] = useState<(AffiliateSummary & { walletReady?: boolean | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/affiliate")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        if (r.ok) setData(d);
        else setError(d.error ?? "Couldn't load affiliate progress.");
      })
      .catch(() => alive && setError("Couldn't load affiliate progress."));
    return () => {
      alive = false;
    };
  }, []);

  if (!refCode) return null;
  const link = `${SITE_ORIGIN}/p/${refCode}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked - the link is on screen to copy by hand
    }
  };

  const tiles = [
    { label: "Pilots referred", value: data ? data.referred.toLocaleString() : "…" },
    { label: "Buyers", value: data ? data.buyers.toLocaleString() : "…" },
    { label: "Paid to wallet", value: data ? chimp(data.paidChimp) : "…" },
  ];
  const rate = data?.ratePercent ?? 10;
  const blurb = data?.approved
    ? `You earn ${rate}% when a pilot you brought in buys an Astrochimp or a property. It lands in this wallet in the same transaction as their purchase - the wallet just needs to already hold some $CHIMP.`
    : `You earn ${rate}% when a pilot you brought in buys an Astrochimp or a property. During the beta, Astro Corp checks and pays commissions by hand.`;

  return (
    <section className="flex flex-col gap-4">
      <SectionHeader
        title="Affiliate"
        aside={data ? `${data.sales.toLocaleString()} sales · ${data.ratePercent}% each${data.approved ? " · auto-pay on" : ""}` : undefined}
      />

      <div className="hud-panel flex flex-col gap-4 p-5" style={tint("var(--hud-amber)")}>
        <div className="flex items-center justify-between">
          <span className="hud-label">Earned · ${TOKEN_SYMBOL}</span>
          <Lamp color="var(--hud-amber)" live={!!data && data.earnedChimp > 0} />
        </div>
        <div className="hud-value text-4xl text-[color:var(--hud-amber)]">
          {error ? "—" : data ? chimp(data.earnedChimp) : "…"}
        </div>
        <p className="text-xs text-muted">
          {error ?? blurb}
          {!error && data?.approved && data.walletReady === false && (
            <span className="mt-2 block text-[color:var(--hud-amber)]">
              This wallet has never held $CHIMP, so commissions can&apos;t be paid into it yet. Get any amount of
              $CHIMP and automatic payouts switch on.
            </span>
          )}
        </p>

        <div className="grid grid-cols-3 gap-3">
          {tiles.map((t) => (
            <div key={t.label} className="hud-row rounded px-3 py-2">
              <div className="hud-label">{t.label}</div>
              <div className="hud-value mt-1 text-xl">{t.value}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mono min-w-0 flex-1 truncate text-xs text-muted">{link}</span>
          <button type="button" onClick={copy} className="hud-btn !px-3 !py-2 !text-[0.7rem]">
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span className="ml-1.5">{copied ? "Copied" : "Copy link"}</span>
          </button>
        </div>
        <p className="text-[11px] text-muted">
          By sharing your link you agree to the{" "}
          <a href="/legal#affiliate" target="_blank" rel="noopener" className="text-accent underline">
            Affiliate Program Terms
          </a>
          .
        </p>
      </div>

      {data && data.recent.length > 0 && (
        <div className="hud-panel">
          <ul>
            {data.recent.map((s, i) => (
              <li key={`${s.createdAt}-${i}`} className="hud-row flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="mono w-24 shrink-0 text-[11px] text-muted">
                  {new Date(s.createdAt).toLocaleDateString(undefined, { month: "short", day: "2-digit" })}{" "}
                  {new Date(s.createdAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted">
                  {s.label} · sold for {chimp(s.priceChimp)}
                </span>
                <span className="hud-value shrink-0 text-sm text-[color:var(--hud-amber)]">
                  +{chimp(s.commissionChimp)} <span className="text-xs font-normal uppercase">{TOKEN_SYMBOL}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
