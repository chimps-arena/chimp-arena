"use client";

/**
 * This week's crew race, and the crew that won last week (its banners fly in
 * Astroworld's Arena until the next winner is known). The rules are in
 * shared/src/crews.ts. Shows nothing while the scores cannot be read.
 */

import { useEffect, useState } from "react";
import type { CrewWeekResponse } from "@chimp-arena/shared";
import { CrewMark } from "@/components/glyphs";
import { SectionHeader, tint } from "@/components/hud";

const REFRESH_MS = 60_000;

/** "2d 14h", "5h 12m", "9m": how long until `endsAt`. */
function timeLeft(endsAt: string, now: number): string {
  const mins = Math.max(0, Math.floor((Date.parse(endsAt) - now) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${mins % 60}m`;
  return `${mins}m`;
}

export function CrewRace({ mySlug }: { mySlug?: string | null }) {
  const [week, setWeek] = useState<CrewWeekResponse | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/crews/week", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body: CrewWeekResponse | null) => {
          if (!live || !body) return;
          setWeek(body);
          setNow(Date.now());
        })
        .catch(() => {});
    void load();
    const poll = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(poll);
    };
  }, []);

  if (!week?.ready) return null;
  const { standings, reigning, gloryDailyCap } = week;
  const top = standings[0]?.score ?? 0;

  return (
    <section className="flex flex-col gap-3" aria-label="This week's crew race">
      <SectionHeader title="This week's race" aside={`closes in ${timeLeft(week.endsAt, now)} · Monday 00:00 UTC`} />

      {reigning && (
        <div className="hud-tag !flex !normal-case !tracking-normal items-center gap-3 p-3 text-sm" style={tint(reigning.color)}>
          <CrewMark slug={reigning.slug} color={reigning.color} size={32} active />
          <span className="text-foreground">
            <b style={{ color: reigning.color }}>{reigning.name}</b> won last week with {reigning.score.toLocaleString()} points. Their banners fly in the Arena this week.
          </span>
        </div>
      )}

      <div className="hud-panel">
        {top === 0 && <div className="px-4 pt-4 text-sm text-muted">Nobody has scored yet this week. The first points take the lead.</div>}
        {standings.map((c, i) => {
          const mine = c.slug === mySlug;
          return (
            <div key={c.slug} className={`hud-row flex items-center gap-4 px-4 py-3${mine ? " hud-row-me" : ""}`}>
              <span className="hud-tag w-12 shrink-0 justify-center !text-sm font-bold" style={top > 0 && i === 0 ? { ...tint(c.color), boxShadow: `0 0 14px -6px ${c.color}` } : undefined}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold" style={{ color: c.color }}>
                    {c.name}
                  </span>
                  {mine && (
                    <span className="hud-tag !py-0 shrink-0" style={tint("var(--hud-cyan)")}>
                      your crew
                    </span>
                  )}
                </div>
                {/* how far behind the leader, drawn to scale */}
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ background: "color-mix(in srgb, var(--hud-edge) 60%, transparent)" }}>
                  <div className="h-full rounded-full" style={{ width: `${top > 0 ? Math.max(c.score > 0 ? 2 : 0, (c.score / top) * 100) : 0}%`, background: c.color }} />
                </div>
                <div className="mono mt-1 text-xs text-muted">
                  {c.active.toLocaleString()} member{c.active === 1 ? "" : "s"} scored this week
                </div>
              </div>
              <div className="hud-value text-right">
                {c.score.toLocaleString()}
                <span className="ml-1 text-xs font-normal text-muted">pts</span>
              </div>
            </div>
          );
        })}
      </div>

      <p className="max-w-prose text-xs text-muted">
        Every member counts: mission XP and Arena Glory earned this week add to your crew&apos;s score.
        {gloryDailyCap ? ` Arena Glory counts up to ${gloryDailyCap.toLocaleString()} a day for each member, so a crew wins by turning up.` : ""} The winning crew flies its banners in the Arena for the next week. It is for standing only: it pays nothing. Guest
        accounts don&apos;t count.
      </p>
    </section>
  );
}
