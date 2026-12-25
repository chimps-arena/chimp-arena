"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Rotate3d } from "lucide-react";
import { SectionHeader, tint } from "@/components/hud";
import type { RosterChimp, RosterTier } from "@/components/home/roster";

// three.js and the model arrive only when the spotlight is on screen.
const ChimpStage = dynamic(() => import("@/components/home/chimp-stage"), { ssr: false });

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

type View = "model" | "art";

/**
 * The roster, as on the brand art's "choose your chimp" panel: one
 * character up large, the rest on a rail. The one up large is the game's
 * own 3D model, live, with its NFT art a tap away. Looking only - a mint
 * draws its character at random, and the copy says so.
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
  const [view, setView] = useState<View>("model");
  // "wait": not on screen yet. "off": this device gets the picture only.
  const [live, setLive] = useState<"wait" | "on" | "off">("wait");
  // The model that has finished loading, by character: the picture under it can go.
  const [readyId, setReadyId] = useState<string | null>(null);
  const [small, setSmall] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  const list = useMemo(() => (filter === "all" ? roster : roster.filter((c) => c.tier === filter)), [roster, filter]);
  const picked = roster.find((c) => c.id === pickedId) ?? roster[0];

  // Start the live model once the spotlight nears the screen. Not at all for
  // people who asked for less motion or less data: they keep the picture.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (saver || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLive("off");
      return;
    }
    setSmall(window.matchMedia("(max-width: 1023px)").matches);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setLive((now) => (now === "wait" ? "on" : now));
        io.disconnect();
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (!picked) return null;
  const t = TIER[picked.tier];
  const body = picked.body;
  const showModel = view === "model" && !!body;
  const modelReady = showModel && live === "on" && readyId === picked.id;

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

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-stretch">
        {/* the one in the spotlight */}
        <div className="hud-panel hud-panel-hot flex flex-col" style={{ ...tint(t.color), "--cut": "20px" } as React.CSSProperties}>
          <div ref={stage} className="chimp-stage" style={{ "--glow": body?.glow ?? t.color } as React.CSSProperties}>
            {showModel ? (
              <>
                {/* the NFT art, far back and out of focus, as the place the model stands in */}
                <Image src={picked.image} alt="" fill sizes="22rem" className="chimp-stage-haze" />
                <span className="chimp-stage-floor" aria-hidden="true" />
                <div className="chimp-stage-body">
                  <Image
                    key={picked.id}
                    src={body.picture}
                    alt={`${picked.name}, ${t.label} Astrochimp, as a 3D character`}
                    fill
                    sizes="(min-width: 1024px) 22rem, 100vw"
                    className="chimp-stage-picture"
                    data-hidden={modelReady}
                  />
                  {live === "on" && (
                    <div className="chimp-stage-model" data-ready={modelReady}>
                      <ChimpStage
                        url={small && body.lite ? body.lite : body.model}
                        name={picked.name}
                        onReady={() => setReadyId(picked.id)}
                        onFail={() => setLive("off")}
                      />
                    </div>
                  )}
                </div>
                {modelReady && (
                  <span className="chimp-stage-hint hud-label" aria-hidden="true">
                    <Rotate3d className="h-3.5 w-3.5" /> Drag to turn
                  </span>
                )}
              </>
            ) : (
              <Image
                key={picked.id}
                src={picked.image}
                alt={`${picked.name}, ${t.label} Astrochimp`}
                fill
                sizes="(min-width: 1024px) 22rem, 100vw"
                className="welcome-pop object-cover"
              />
            )}

            {body && (
              <div className="hud-switch chimp-stage-switch">
                <button type="button" aria-pressed={view === "model"} onClick={() => setView("model")}>
                  3D
                </button>
                <button type="button" aria-pressed={view === "art"} onClick={() => setView("art")}>
                  Art
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2 p-5 pt-4">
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

          {/* rows that scroll sideways together: two on a phone, three beside the tall spotlight */}
          <div ref={rail} className="rail -mx-4 px-4 pb-2 pt-1 sm:mx-0 sm:px-1">
            <div className="grid grid-flow-col grid-rows-2 gap-3 [grid-auto-columns:6.75rem] sm:[grid-auto-columns:7.5rem] lg:grid-rows-3 lg:[grid-auto-columns:6.75rem]">
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === picked.id}
                  onClick={() => setPickedId(c.id)}
                  className="chimp-card text-left"
                  style={tint(TIER[c.tier].color)}
                >
                  <div className="relative aspect-[4/5] w-full lg:aspect-square">
                    <Image src={c.image} alt="" fill sizes="120px" className="object-cover" />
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
            <p className="text-sm text-muted">Every mint is a random draw.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
