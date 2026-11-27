import { supabaseAdmin } from "@/lib/supabase/server";
import { MISSION_DEFS, MISSION_RULES, utcDay } from "@/lib/game/config";
import { currentWeekStart, previousWeekStart } from "@/lib/game/economy";
import { INCOME_SOURCES, type IncomeSource, toChimp } from "@/lib/analytics/income";

/**
 * Everything on the team stats page (devlog #20), from our own tables.
 * Read-only. Guests (wallet "guest_...") are counted as their own group
 * and left out of leaderboards, same as the weekly $CHIMP pool.
 */
type Db = ReturnType<typeof supabaseAdmin>;
const DAYS = 30;

export interface DayRow {
  day: string;
  visitors: number;
  views: number;
  newWallets: number;
  newGuests: number;
  activePlayers: number;
  missions: number;
  mining: number;
  mints: number;
  properties: number;
  welcomeBacks: number;
}
export interface Leader { handle: string; value: number; }
export interface WeekLeaders {
  weekStart: string;
  overall: Leader[];
  missions: { slug: string; title: string; lowerIsBetter: boolean; top: Leader[] }[];
}
export interface IncomeMonth { month: string; bySource: Partial<Record<IncomeSource, number>>; game: number; }
export interface Stats {
  days: DayRow[];
  allTime: {
    wallets: number; guests: number; missions: number; mining: number;
    mints: number; properties: number; emailSignups: number; referrals: number;
  };
  topPages: { path: string; views: number }[];
  leaders: WeekLeaders[];
  income: { months: IncomeMonth[]; totals: Partial<Record<IncomeSource, number>>; game: number; synced: boolean };
}

const isGuest = (w: string) => w.startsWith("guest_");
const dayOf = (iso: string) => iso.slice(0, 10);

/** Supabase returns at most 1000 rows per request; page through. */
async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error || !data) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

const count = async (db: Db, table: string, f?: (q: ReturnType<ReturnType<Db["from"]>["select"]>) => unknown) => {
  let q = db.from(table).select("*", { count: "exact", head: true });
  if (f) q = f(q) as typeof q;
  const { count: n } = await q;
  return n ?? 0;
};

async function handles(db: Db, wallets: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!wallets.length) return map;
  const { data } = await db.from("players").select("wallet, handle").in("wallet", wallets);
  for (const r of data ?? []) map.set(r.wallet, r.handle);
  return map;
}

async function weekLeaders(db: Db, weekStart: string): Promise<WeekLeaders> {
  const end = new Date(Date.parse(weekStart + "T00:00:00Z") + 7 * 86_400_000).toISOString();
  const [xpRows, runs] = await Promise.all([
    db.from("weekly_xp_live").select("wallet, xp_earned").eq("week_start", weekStart)
      .not("wallet", "like", "guest_%").order("xp_earned", { ascending: false }).limit(10),
    all<{ wallet: string; mission_slug: string; score: number }>((a, b) =>
      db.from("mission_runs").select("wallet, mission_slug, score")
        .gte("created_at", weekStart + "T00:00:00Z").lt("created_at", end)
        .not("wallet", "like", "guest_%").range(a, b)),
  ]);

  const missions = MISSION_DEFS.filter((m) => !m.comingSoon).map((m) => {
    const lowerIsBetter = MISSION_RULES[m.slug]?.higherIsBetter === false;
    const best = new Map<string, number>();
    for (const r of runs) {
      if (r.mission_slug !== m.slug) continue;
      const cur = best.get(r.wallet);
      if (cur === undefined || (lowerIsBetter ? r.score < cur : r.score > cur)) best.set(r.wallet, r.score);
    }
    const top = [...best.entries()].sort((x, y) => (lowerIsBetter ? x[1] - y[1] : y[1] - x[1])).slice(0, 5);
    return { slug: m.slug, title: m.title, lowerIsBetter, top: top.map(([wallet, value]) => ({ handle: wallet, value })) };
  });

  const overall = (xpRows.data ?? []).map((r) => ({ handle: r.wallet as string, value: r.xp_earned as number }));
  const names = await handles(db, [...new Set([...overall.map((l) => l.handle), ...missions.flatMap((m) => m.top.map((t) => t.handle))])]);
  const name = (l: Leader) => ({ ...l, handle: names.get(l.handle) ?? l.handle.slice(0, 4) + "…" });
  return { weekStart, overall: overall.map(name), missions: missions.map((m) => ({ ...m, top: m.top.map(name) })) };
}

export async function getStats(): Promise<Stats> {
  const db = supabaseAdmin();
  const today = utcDay();
  const sinceDay = utcDay(new Date(Date.now() - (DAYS - 1) * 86_400_000));
  const since = sinceDay + "T00:00:00Z";

  const [visits, pages, players, runs, mining, mints, props, welcome, income] = await Promise.all([
    all<{ day: string; views: number }>((a, b) => db.from("site_visits").select("day, views").gte("day", sinceDay).range(a, b)),
    all<{ path: string; views: number }>((a, b) =>
      db.from("site_page_views").select("path, views").gte("day", utcDay(new Date(Date.now() - 6 * 86_400_000))).range(a, b)),
    all<{ wallet: string; created_at: string }>((a, b) => db.from("players").select("wallet, created_at").gte("created_at", since).range(a, b)),
    all<{ wallet: string; day: string }>((a, b) => db.from("mission_runs").select("wallet, day").gte("day", sinceDay).range(a, b)),
    all<{ wallet: string; submitted_at: string }>((a, b) =>
      db.from("mining_permits").select("wallet, submitted_at").gte("submitted_at", since).range(a, b)),
    all<{ created_at: string }>((a, b) => db.from("nft_mint_claims").select("created_at").gte("created_at", since).range(a, b)),
    all<{ created_at: string }>((a, b) =>
      db.from("property_mint_claims").select("created_at").neq("asset_address", "pending").gte("created_at", since).range(a, b)),
    all<{ day: string }>((a, b) => db.from("welcome_bonuses").select("day").gte("day", sinceDay).range(a, b)),
    all<{ block_time: string; source: IncomeSource; amount_base: string }>((a, b) =>
      db.from("chimp_income").select("block_time, source, amount_base").gt("amount_base", 0).order("block_time").range(a, b)),
  ]);

  const days: DayRow[] = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const day = utcDay(new Date(Date.parse(today + "T00:00:00Z") - i * 86_400_000));
    days.push({ day, visitors: 0, views: 0, newWallets: 0, newGuests: 0, activePlayers: 0, missions: 0, mining: 0, mints: 0, properties: 0, welcomeBacks: 0 });
  }
  const at = new Map(days.map((d) => [d.day, d]));
  for (const v of visits) { const d = at.get(v.day); if (d) { d.visitors++; d.views += v.views; } }
  for (const p of players) { const d = at.get(dayOf(p.created_at)); if (d) { if (isGuest(p.wallet)) d.newGuests++; else d.newWallets++; } }
  const active = new Map<string, Set<string>>();
  for (const r of runs) {
    const d = at.get(r.day); if (!d) continue;
    d.missions++;
    if (!active.has(r.day)) active.set(r.day, new Set());
    active.get(r.day)!.add(r.wallet);
  }
  for (const m of mining) { const d = at.get(dayOf(m.submitted_at)); if (d) { d.mining++; (active.get(d.day) ?? active.set(d.day, new Set()).get(d.day)!).add(m.wallet); } }
  for (const [day, set] of active) { const d = at.get(day); if (d) d.activePlayers = set.size; }
  for (const m of mints) { const d = at.get(dayOf(m.created_at)); if (d) d.mints++; }
  for (const p of props) { const d = at.get(dayOf(p.created_at)); if (d) d.properties++; }
  for (const w of welcome) { const d = at.get(w.day); if (d) d.welcomeBacks++; }

  const pageViews = new Map<string, number>();
  for (const p of pages) pageViews.set(p.path, (pageViews.get(p.path) ?? 0) + p.views);
  const topPages = [...pageViews.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([path, views]) => ({ path, views }));

  const [wallets, guests, missionsAll, miningAll, mintsAll, propsAll, emailSignups, referrals] = await Promise.all([
    count(db, "players", (q) => q.not("wallet", "like", "guest_%")),
    count(db, "players", (q) => q.like("wallet", "guest_%")),
    count(db, "mission_runs"),
    count(db, "mining_permits", (q) => q.not("submitted_at", "is", null)),
    count(db, "nft_mint_claims"),
    count(db, "property_mint_claims", (q) => q.neq("asset_address", "pending")),
    count(db, "launch_signups"),
    count(db, "referrals"),
  ]);

  const monthMap = new Map<string, IncomeMonth>();
  const totals: Partial<Record<IncomeSource, number>> = {};
  let game = 0;
  for (const r of income) {
    const month = r.block_time.slice(0, 7);
    const amt = toChimp(r.amount_base);
    const m = monthMap.get(month) ?? { month, bySource: {}, game: 0 };
    m.bySource[r.source] = (m.bySource[r.source] ?? 0) + amt;
    totals[r.source] = (totals[r.source] ?? 0) + amt;
    if (r.source !== "other") { m.game += amt; game += amt; }
    monthMap.set(month, m);
  }

  const thisWeek = currentWeekStart();
  const leaders = await Promise.all([weekLeaders(db, thisWeek), weekLeaders(db, previousWeekStart(thisWeek))]);

  return {
    days,
    allTime: { wallets, guests, missions: missionsAll, mining: miningAll, mints: mintsAll, properties: propsAll, emailSignups, referrals },
    topPages,
    leaders,
    income: { months: [...monthMap.values()].reverse(), totals, game, synced: income.length > 0 },
  };
}

export { INCOME_SOURCES };
