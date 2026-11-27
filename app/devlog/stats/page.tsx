import type { ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { PageHeader, SectionHeader, tint } from "@/components/hud";
import { DEVLOG_COOKIE, tokenValid } from "@/lib/devlog";
import { getStats, type DayRow, type WeekLeaders } from "@/lib/analytics/stats";
import { INCOME_SOURCES, syncChimpIncome, type IncomeSource } from "@/lib/analytics/income";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const metadata = {
  title: "Team stats",
  robots: { index: false, follow: false },
};

/**
 * Team stats (devlog #20). Same PIN as the dev log. Visitors come from the
 * cookie-free counter (app/api/v), $CHIMP income from Astro Corp's token
 * account on-chain (lib/analytics/income), everything else from game tables.
 * The dev-share rate is a private setting (DEV_SHARE_PERCENT on Vercel),
 * kept out of the public repo.
 */
const n = (v: number) => v.toLocaleString("en-US");
const chimp = (v: number) => Math.round(v).toLocaleString("en-US");
const shortDay = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const sum = (rows: DayRow[], k: keyof Omit<DayRow, "day">) => rows.reduce((s, r) => s + r[k], 0);

function Tile({ label, value, sub, color = "var(--hud-cyan)" }: { label: string; value: ReactNode; sub?: ReactNode; color?: string }) {
  return (
    <div className="hud-panel flex flex-col gap-1 p-4" style={tint(color)}>
      <div className="hud-label">{label}</div>
      <div className="hud-value text-2xl">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

/** 30 daily bars, one series. Hover or focus a bar for its day and value. */
function Bars({ title, rows, get, unit }: { title: string; rows: DayRow[]; get: (r: DayRow) => number; unit: string }) {
  const max = Math.max(1, ...rows.map(get));
  const total = rows.reduce((s, r) => s + get(r), 0);
  return (
    <div className="hud-panel flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <div className="hud-label">{title}</div>
        <div className="mono text-xs text-muted">{n(total)} in 30 days · peak {n(max)}</div>
      </div>
      <div className="flex h-28 items-end gap-[2px]" role="img" aria-label={`${title}, daily for 30 days, ${n(total)} total`}>
        {rows.map((r) => {
          const v = get(r);
          return (
            <div key={r.day} tabIndex={0} className="group relative flex h-full flex-1 items-end outline-none">
              <div
                className="w-full rounded-t-[4px] transition-opacity group-hover:opacity-80 group-focus:opacity-80"
                style={{ height: v ? `${Math.max(3, (v / max) * 100)}%` : "1px", background: v ? "var(--hud-amber)" : "var(--hud-edge)" }}
              />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded border bg-[color:var(--surface-2)] px-2 py-1 text-xs group-hover:block group-focus:block" style={{ borderColor: "var(--hud-edge)" }}>
                {shortDay(r.day)}: <strong>{n(v)}</strong> {unit}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mono flex justify-between text-[0.65rem] text-muted">
        <span>{shortDay(rows[0].day)}</span>
        <span>today</span>
      </div>
    </div>
  );
}

function LeaderList({ title, rows, unit }: { title: string; rows: { handle: string; value: number }[]; unit: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="hud-label">{title}</div>
      {rows.length === 0 ? (
        <div className="text-sm text-muted">No runs yet.</div>
      ) : (
        <ol className="flex flex-col text-sm">
          {rows.map((r, i) => (
            <li key={i} className="flex justify-between gap-3 border-b py-1 last:border-0" style={{ borderColor: "var(--hud-edge)" }}>
              <span className="min-w-0 truncate"><span className="mono text-muted">{i + 1}.</span> {r.handle}</span>
              <span className="mono shrink-0">{n(r.value)} {unit}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Week({ label, w }: { label: string; w: WeekLeaders }) {
  return (
    <div className="hud-panel flex flex-col gap-4 p-5">
      <div className="flex items-baseline justify-between">
        <h3 className="font-bold uppercase">{label}</h3>
        <span className="mono text-xs text-muted">from {shortDay(w.weekStart)}</span>
      </div>
      <LeaderList title="Overall (XP)" rows={w.overall} unit="XP" />
      <div className="grid gap-4 sm:grid-cols-2">
        {w.missions.map((m) => (
          <LeaderList key={m.slug} title={`${m.title}${m.lowerIsBetter ? " (lowest wins)" : ""}`} rows={m.top} unit="" />
        ))}
      </div>
    </div>
  );
}

export default async function StatsPage() {
  const jar = await cookies();
  if (!tokenValid(jar.get(DEVLOG_COOKIE)?.value)) {
    return (
      <div className="hud-panel mx-auto mt-10 max-w-md p-8 text-center">
        <p>Unlock the <Link href="/devlog" className="underline">dev log</Link> first, then come back here.</p>
      </div>
    );
  }

  let syncNote = "";
  try {
    const s = await syncChimpIncome(7000);
    if (s.pending) syncNote = `${n(s.pending)} payments still loading from the chain - refresh in a moment.`;
  } catch (e) {
    console.error("stats: chimp income sync failed", e);
    syncNote = "Couldn't reach Solana just now; income shows what was already loaded.";
  }

  const stats = await getStats();
  const { days, allTime, income } = stats;
  const last7 = days.slice(-7);
  const today = days[days.length - 1];
  const pct = Number(process.env.DEV_SHARE_PERCENT);
  const sharePct = Number.isFinite(pct) && pct > 0 ? pct : null;
  const sources = (Object.keys(INCOME_SOURCES) as IncomeSource[]).filter((s) => income.totals[s]);

  return (
    <div className="hud mx-auto flex max-w-6xl flex-col gap-8">
      <PageHeader kicker="Team only · stats" title="Stats" blurb="Visitors, players, games, sales and Astro Corp's $CHIMP income. Days are UTC.">
        <Link href="/devlog" className="hud-btn hud-btn-ghost !py-2 !text-[0.7rem]">◂ Dev log</Link>
      </PageHeader>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Visitors" value={n(sum(last7, "visitors"))} sub={`last 7 days · today ${n(today.visitors)} · ${n(sum(days, "visitors"))} in 30d`} />
        <Tile label="Active players" value={n(sum(last7, "activePlayers"))} sub={`player-days, last 7 days · today ${n(today.activePlayers)}`} />
        <Tile label="Games played" value={n(allTime.missions + allTime.mining)} sub={`all time · ${n(sum(last7, "missions") + sum(last7, "mining"))} last 7 days`} />
        <Tile label="New players" value={n(sum(last7, "newWallets"))} sub={`wallets, last 7 days · ${n(sum(last7, "newGuests"))} guests · ${n(allTime.wallets)} wallets all time`} />
        <Tile label="Astrochimps minted" value={n(allTime.mints)} sub={`all time · ${n(sum(last7, "mints"))} last 7 days`} color="var(--hud-amber)" />
        <Tile label="Properties sold" value={n(allTime.properties)} sub={`all time · ${n(sum(last7, "properties"))} last 7 days`} color="var(--hud-amber)" />
        <Tile label="Game $CHIMP income" value={chimp(income.game)} sub="all time, into Astro Corp" color="var(--hud-amber)" />
        <Tile label="Email sign-ups · referrals" value={`${n(allTime.emailSignups)} · ${n(allTime.referrals)}`} sub={`${n(sum(last7, "welcomeBacks"))} welcome-backs collected, last 7 days`} />
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Last 30 days" aside="hover a bar for the day" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Bars title="Visitors" rows={days} get={(r) => r.visitors} unit="visitors" />
          <Bars title="Active players" rows={days} get={(r) => r.activePlayers} unit="players" />
          <Bars title="Games played" rows={days} get={(r) => r.missions + r.mining} unit="games" />
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Weekly leaders" aside="guests not ranked" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Week label="This week" w={stats.leaders[0]} />
          <Week label="Last week" w={stats.leaders[1]} />
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="$CHIMP into Astro Corp" aside="read from the chain" />
        {syncNote && <div className="text-sm text-muted">{syncNote}</div>}
        {!income.synced ? (
          <div className="hud-panel p-5 text-sm text-muted">Nothing loaded yet.</div>
        ) : (
          <div className="hud-panel overflow-x-auto p-4">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="hud-label text-left">
                  <th className="py-2 pr-3">Month</th>
                  {sources.map((s) => <th key={s} className="py-2 pr-3 text-right">{INCOME_SOURCES[s]}</th>)}
                  <th className="py-2 pr-3 text-right">Game total</th>
                  <th className="py-2 text-right">Dev share{sharePct ? ` (${sharePct}%)` : ""}</th>
                </tr>
              </thead>
              <tbody className="mono">
                {income.months.map((m) => (
                  <tr key={m.month} className="border-t" style={{ borderColor: "var(--hud-edge)" }}>
                    <td className="whitespace-nowrap py-2 pr-3">{m.month}</td>
                    {sources.map((s) => <td key={s} className="py-2 pr-3 text-right">{m.bySource[s] ? chimp(m.bySource[s]!) : "-"}</td>)}
                    <td className="py-2 pr-3 text-right font-bold">{chimp(m.game)}</td>
                    <td className="py-2 text-right" style={{ color: "var(--hud-amber)" }}>{sharePct ? chimp((m.game * sharePct) / 100) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-muted">
              Game total leaves out &quot;Other&quot;: transfers into Astro Corp with no game payment tag (team moves, swaps).
              {!sharePct && " Dev share appears once DEV_SHARE_PERCENT is set in Vercel's environment variables."}
            </p>
          </div>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <SectionHeader title="Top pages" aside="last 7 days" />
          <div className="hud-panel p-4">
            {stats.topPages.length === 0 ? (
              <div className="text-sm text-muted">No visits counted yet.</div>
            ) : (
              <ol className="flex flex-col text-sm">
                {stats.topPages.map((p) => (
                  <li key={p.path} className="flex justify-between gap-3 border-b py-1 last:border-0" style={{ borderColor: "var(--hud-edge)" }}>
                    <span className="mono min-w-0 truncate">{p.path}</span>
                    <span className="mono shrink-0">{n(p.views)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <SectionHeader title="Day by day" aside="last 14 days" />
          <div className="hud-panel overflow-x-auto p-4">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="hud-label text-left">
                  <th className="py-1 pr-2">Day</th>
                  <th className="py-1 pr-2 text-right">Visitors</th>
                  <th className="py-1 pr-2 text-right">Players</th>
                  <th className="py-1 pr-2 text-right">Games</th>
                  <th className="py-1 pr-2 text-right">New</th>
                  <th className="py-1 pr-2 text-right">Mints</th>
                  <th className="py-1 text-right">Props</th>
                </tr>
              </thead>
              <tbody className="mono">
                {days.slice(-14).reverse().map((r) => (
                  <tr key={r.day} className="border-t" style={{ borderColor: "var(--hud-edge)" }}>
                    <td className="py-1 pr-2">{shortDay(r.day)}</td>
                    <td className="py-1 pr-2 text-right">{n(r.visitors)}</td>
                    <td className="py-1 pr-2 text-right">{n(r.activePlayers)}</td>
                    <td className="py-1 pr-2 text-right">{n(r.missions + r.mining)}</td>
                    <td className="py-1 pr-2 text-right">{n(r.newWallets)}{r.newGuests ? `+${r.newGuests}g` : ""}</td>
                    <td className="py-1 pr-2 text-right">{n(r.mints)}</td>
                    <td className="py-1 text-right">{n(r.properties)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <p className="text-xs text-muted">
        Visitors are counted from Nov 27 on, without cookies: one per browser per day, bots skipped. Games played = missions cleared + mining runs.
        Active players = distinct players who played that day.
      </p>
    </div>
  );
}
