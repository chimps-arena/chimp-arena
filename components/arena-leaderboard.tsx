"use client";

/**
 * The Arena's top fighters, by Glory (earned in Astroworld's Arena matches:
 * see shared/src/glory.ts). Shows nothing at all on a deployment that is not
 * keeping Glory yet.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { Swords } from "lucide-react";
import { arenaRank } from "@chimp-arena/shared";
import { crewBySlug } from "@/lib/game/config";
import { SectionHeader, tint } from "@/components/hud";

interface Fighter {
  rank: number;
  handle: string;
  crewSlug: string | null;
  glory: number;
  matches: number;
  wins: number;
  kills: number;
}

const RANK_COLOR: Record<number, string> = { 1: "#ffc23a", 2: "#cbd5e1", 3: "#e0894f" };
const REFRESH_MS = 30_000;

export function ArenaLeaderboard({ highlightHandle }: { highlightHandle?: string | null }) {
  // undefined: still loading. null: Glory is not kept here.
  const [fighters, setFighters] = useState<Fighter[] | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/astroworld/leaderboard", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body: { fighters?: Fighter[] | null } | null) => {
          if (live && body) setFighters(body.fighters ?? null);
        })
        .catch(() => {});
    void load();
    const poll = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(poll);
    };
  }, []);

  if (!fighters) return null;
  return (
    <section className="flex flex-col gap-3" aria-label="Arena leaderboard">
      <SectionHeader title="Arena · top fighters" aside="Glory" />
      <div className="hud-panel">
        {fighters.length === 0 && <div className="p-6 text-center text-sm text-muted">Nobody has fought for Glory yet. Be the first on the board.</div>}
        {fighters.map((f) => {
          const crew = crewBySlug(f.crewSlug);
          const color = RANK_COLOR[f.rank];
          const isMe = !!highlightHandle && f.handle === highlightHandle;
          return (
            <div key={f.rank} className={`hud-row flex items-center gap-4 px-4 py-3${isMe ? " hud-row-me" : ""}`}>
              <span className="hud-tag w-12 shrink-0 justify-center !text-sm font-bold" style={color ? { ...tint(color), boxShadow: `0 0 14px -6px ${color}` } : undefined}>
                {String(f.rank).padStart(2, "0")}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold">{f.handle}</span>
                  {isMe && (
                    <span className="hud-tag !py-0 shrink-0" style={tint("var(--hud-cyan)")}>
                      you
                    </span>
                  )}
                </div>
                <div className="mono text-xs text-muted">
                  {arenaRank(f.glory).name} · {f.wins.toLocaleString()} win{f.wins === 1 ? "" : "s"} in {f.matches.toLocaleString()} match{f.matches === 1 ? "" : "es"}
                  {crew && <span style={{ color: crew.color }}> · {crew.name}</span>}
                </div>
              </div>
              <div className="hud-value text-right">
                {f.glory.toLocaleString()}
                <span className="ml-1 text-xs font-normal text-muted">Glory</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-xs text-muted">Glory is earned in Arena matches in Astroworld. It is for rank and bragging rights only: it buys nothing and pays nothing. Only wallet players are ranked.</p>
        <Link href="/astroworld" className="hud-btn !px-4 !py-2 !text-xs">
          <Swords className="h-4 w-4" aria-hidden="true" />
          Fight in the Arena
        </Link>
      </div>
    </section>
  );
}
