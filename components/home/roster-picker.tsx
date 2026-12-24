"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SectionHeader, tint } from "@/components/hud";
import type { RosterChimp, RosterTier } from "@/components/home/roster";

const TIER: Record<RosterTier, { label: string; color: string; how: string }> = {
  common: { label: "Common", color: "var(--neon)", how: "About 85 of every 100 mints." },
  rare: { label: "Rare", color: "var(--accent-3)", how: "About 15 of every 100 mints." },
  one_of_one: { label: "One of One", color: "var(--gold)", how: "Only one exists. A bonus draw." },
};

const FILTERS: { key: RosterTier | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "common", label: "Common" },
  { key: "rare", label: "Rare" },
  { key: "one_of_one", label: "One of One" },
];

/**
 * The roster, as on the brand art's "choose your chimp" panel: one
 * character up large, the rest on a rail. Looking only - a mint draws its
 * character at random, and the copy says so.
 */
export function RosterPicker({
  roster,
  title = "Meet the Astrochimpz",
  cta = true,
}: {
  roster: RosterChimp[];
  title?: string;
  /** The mint button; off on the mint page itself. */
  cta?: boolean;
}) {
  const [filter, setFilter] = useState<RosterTier | "all">("all");
  const [pickedId, setPickedId] = useState(() => roster.find((c) => c.name === "Deezy Chimp")?.id ?? roster[0]?.id);
  const rail = useRef<HTMLDivElement>(null);

  const list = useMemo(() => (filter === "all" ? roster : roster.filter((c) => c.tier === filter)), [roster, filter]);
  const picked = roster.find((c) => c.id === pickedId) ?? roster[0];
  if (!picked) return null;
  const t = TIER[picked.tier];

  function choose(next: RosterTier | "all") {
    setFilter(next);
    const first = next === "all" ? null : roster.find((c) => c.tier === next);
    if (first) setPickedId(first.id);
    rail.current?.scrollTo({ left: 0 });
  }
  function slide(dir: 1 | -1) {
    const el = rail.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <section className="flex flex-col gap-6">
      <SectionHeader title={title} aside={`${roster.length} characters`} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:items-stretch">
        {/* the one in the spotlight */}
        <div className="hud-panel hud-panel-hot flex flex-col" style={{ ...tint(t.color), "--cut": "20px" } as React.CSSProperties}>
          <div className="relative aspect-square w-full">
            <Image
              key={picked.id}
              src={picked.image}
              alt={`${picked.name}, ${t.label} Astrochimp`}
              fill
              sizes="(min-width: 1024px) 21rem, 100vw"
              className="welcome-pop object-cover"
            />
            <div
              className="absolute inset-x-0 bottom-0 h-1/3"
              style={{ background: "linear-gradient(180deg, transparent, color-mix(in srgb, #120a26 94%, transparent))" }}
            />
          </div>
          <div className="flex flex-col gap-2 p-5 pt-2">
            <span className="hud-tag w-fit" style={tint(t.color)}>
              {t.label}
            </span>
            <div className="arena-title text-2xl">{picked.name}</div>
            <p className="text-sm text-muted">{t.how}</p>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="hud-switch max-w-full overflow-x-auto">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => choose(f.key)} className="whitespace-nowrap">
                  {f.label}
                </button>
              ))}
            </div>
            <div className="hidden gap-2 sm:flex">
              <button type="button" aria-label="Earlier characters" onClick={() => slide(-1)} className="icon-ring !h-9 !w-9" style={tint("var(--neon)")}>
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" aria-label="More characters" onClick={() => slide(1)} className="icon-ring !h-9 !w-9" style={tint("var(--neon)")}>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* two rows that scroll sideways together */}
          <div ref={rail} className="rail -mx-4 px-4 pb-2 pt-1 sm:mx-0 sm:px-1">
            <div className="grid grid-flow-col grid-rows-2 gap-3 [grid-auto-columns:6.75rem] sm:[grid-auto-columns:8rem]">
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === picked.id}
                  onClick={() => setPickedId(c.id)}
                  className="chimp-card text-left"
                  style={tint(TIER[c.tier].color)}
                >
                  <div className="relative aspect-[4/5] w-full">
                    <Image src={c.image} alt="" fill sizes="128px" className="object-cover" />
                  </div>
                  <div className="truncate px-2 py-1.5 text-[0.7rem] font-semibold uppercase tracking-wide">{c.name}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-3">
            {cta && (
              <Link href="/mint" className="hud-btn">
                Mint an Astrochimp ▸
              </Link>
            )}
            <p className="text-sm text-muted">
              Every mint is a random draw.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
