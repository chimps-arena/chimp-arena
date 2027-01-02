/**
 * Everything on the team's analytics page (/devlog/analytics, devlog #20),
 * read from the site's own tables. Read-only and server-only.
 *
 * Each section is loaded on its own. When its table is missing or a read
 * fails, that section comes back null, the page says "not available" there,
 * and the rest still shows.
 *
 * Days are UTC days and weeks start on Monday 00:00 UTC, the same week the
 * players' "this week" XP runs on (currentWeekStart, lib/game/economy.ts).
 * Guest accounts (wallet "guest_...") are counted as their own group and are
 * left out of the leaders, the same rule as the site's leaderboards.
 */
import { supabaseAdmin } from "@/lib/supabase/server";
import { feedbackLately } from "@/lib/astroworld/feedback-store";
import { ASTRO_CORP_WALLET, CHIMP_DECIMALS, MINING_PERMIT_PRICE_BASE, RENAME_PRICE_BASE, mintPriceBaseAt } from "@/lib/chain/mint-config";
import { MISSION_DEFS, MISSION_RULES } from "@/lib/game/config";
import { currentWeekStart, previousWeekStart } from "@/lib/game/economy";
import { DAY_MS, dayOfIso, daysBefore, lastDays, sumByDay, sumRecent, utcDayOf, type Recent } from "@/lib/analytics/days";

type Db = ReturnType<typeof supabaseAdmin>;

/** Today, the last 7 days, the last 30 days and all time. */
export interface Period extends Recent {
  all: number;
}

/** `counting: false`: the visitor table is not there yet (migration 0050 has not been run). */
export type Visitors = { counting: false } | { counting: true; counts: Period; daily: number[] };

export interface Players {
  wallets: Period;
  guests: Period;
  seenWeek: number;
  seenMonth: number;
  dailyWallets: number[];
  dailyGuests: number[];
}

export interface GameLine {
  slug: string;
  title: string;
  /** Taken offline for now: no new plays can come in. */
  offline: boolean;
  counts: Period;
}

export interface Arena {
  matches: Period;
  /** One for every signed-in fighter in every match. */
  results: Period;
  daily: number[];
}

export interface Games {
  missions: GameLine[];
  missionsTotal: Period;
  dailyMissions: number[];
  /** Null: Arena matches could not be read. */
  arena: Arena | null;
}

export interface Mints {
  total: Period;
  tiers: { label: string; counts: Period }[];
  /** Free bonus One of One NFTs handed out by the draw. Null: could not be read. */
  bonus: Period | null;
  daily: number[];
}

export interface Properties {
  sold: Period;
  chimp: Period;
  daily: number[];
}

export interface Leader {
  handle: string;
  value: number;
}

export interface Board {
  title: string;
  unit: string;
  /** Null: this board could not be read. */
  top: Leader[] | null;
}

export interface WeekLeaders {
  weekStart: string;
  lastDay: string;
  boards: Board[];
}

/** Whole $CHIMP. `total` is what reached Astro Corp: the four kinds of sale less what went to affiliates. */
export interface IncomeLine {
  key: string;
  mints: number;
  properties: number;
  renames: number;
  mining: number;
  affiliates: number;
  total: number;
}

export interface Income {
  /** This week first, then the seven before it. Keys are the Monday each week starts on. */
  weeks: IncomeLine[];
  /** This month first, back to the first sale. Keys are "2026-12". */
  months: IncomeLine[];
  all: IncomeLine;
}

/** `today` here means the last 24 hours. */
export interface Feedback {
  people: Period;
  auto: Period;
}

export interface Growth {
  referrals: Period;
  emailSignups: number;
  /** Affiliate commissions paid inside a purchase. Null: could not be read. */
  commissions: { count: number; chimp: number } | null;
}

export interface Analytics {
  today: string;
  /** The last 14 days, newest first. Every `daily` list above lines up with it. */
  days: string[];
  visitors: Visitors | null;
  players: Players | null;
  games: Games | null;
  mints: Mints | null;
  properties: Properties | null;
  /** This week, then last week. */
  leaders: WeekLeaders[] | null;
  income: Income | null;
  feedback: Feedback | null;
  growth: Growth | null;
}

const GUEST = "guest_%";
const HEAD = { count: "exact" as const, head: true };
/** Supabase hands back at most this many rows a request. */
const PAGE = 1000;
/** Past this a section says "not available" rather than show half a count. */
const MAX_PAGES = 50;
const TOP = 5;
const DAYS_SHOWN = 14;
const WEEKS_SHOWN = 8;
const MONTHS_SHOWN = 24;
/** $CHIMP's own decimals (9), not the stale 6 in lib/game/economy.ts. */
const CHIMP_UNIT = 10n ** BigInt(CHIMP_DECIMALS);
/** "All time" for the feedback counts, which are asked for by the hour. */
const EVER_HOURS = 24 * 365 * 100;
/** Postgres' and the API's words for "no such table, view or column". */
const NOT_SET_UP = new Set(["42P01", "42703", "PGRST204", "PGRST205"]);

/** Every row of a query, a page at a time. Throws when a page cannot be read. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i++) {
    if (i === MAX_PAGES) throw new Error("too many rows to read in one visit");
    const { data, error } = await page(i * PAGE, (i + 1) * PAGE - 1);
    if (error || !Array.isArray(data)) throw new Error("rows could not be read");
    out.push(...(data as T[]));
    if (data.length < PAGE) return out;
  }
}

/** A row count. Throws when it cannot be had: a missing table answers with no number and no error. */
async function count(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count: n, error } = await query;
  if (error || n === null) throw new Error("rows could not be counted");
  return n;
}

/** One section's numbers, or null when they could not be loaded. */
async function section<T>(name: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (e) {
    console.error(`analytics: ${name} could not be loaded`, e);
    return null;
  }
}

const toChimp = (base: bigint) => Number(base / CHIMP_UNIT) + Number(base % CHIMP_UNIT) / Number(CHIMP_UNIT);

/* ------------------------------- visitors ------------------------------- */

async function loadVisitors(db: Db, today: string, days: string[]): Promise<Visitors> {
  const { data, error } = await db.from("site_visits_daily").select("day, visitors").gte("day", daysBefore(today, 29)).lte("day", today);
  if (error) {
    if (NOT_SET_UP.has(error.code ?? "")) return { counting: false };
    throw new Error(error.message);
  }
  const rows = (data ?? []) as { day: string; visitors: number }[];
  const total = await count(db.from("site_visits").select("day", HEAD));
  const day = (r: { day: string }) => dayOfIso(r.day);
  const visitors = (r: { visitors: number }) => r.visitors;
  return { counting: true, counts: { ...sumRecent(rows, today, day, visitors), all: total }, daily: sumByDay(rows, days, day, visitors) };
}

/* -------------------------------- players ------------------------------- */

async function loadPlayers(db: Db, today: string, days: string[]): Promise<Players> {
  const monthFrom = `${daysBefore(today, 29)}T00:00:00Z`;
  const weekFrom = `${daysBefore(today, 6)}T00:00:00Z`;
  const [rows, wallets, guests, seenWeek, seenMonth] = await Promise.all([
    all<{ wallet: string; created_at: string }>((a, b) => db.from("players").select("wallet, created_at").gte("created_at", monthFrom).order("created_at").order("wallet").range(a, b)),
    count(db.from("players").select("wallet", HEAD).not("wallet", "like", GUEST)),
    count(db.from("players").select("wallet", HEAD).like("wallet", GUEST)),
    count(db.from("players").select("wallet", HEAD).gte("last_seen", weekFrom)),
    count(db.from("players").select("wallet", HEAD).gte("last_seen", monthFrom)),
  ]);
  const day = (r: { created_at: string }) => dayOfIso(r.created_at);
  const newGuests = rows.filter((r) => r.wallet.startsWith("guest_"));
  const newWallets = rows.filter((r) => !r.wallet.startsWith("guest_"));
  return {
    wallets: { ...sumRecent(newWallets, today, day), all: wallets },
    guests: { ...sumRecent(newGuests, today, day), all: guests },
    seenWeek,
    seenMonth,
    dailyWallets: sumByDay(newWallets, days, day),
    dailyGuests: sumByDay(newGuests, days, day),
  };
}

/* --------------------------------- games -------------------------------- */

async function loadArena(db: Db, today: string, days: string[]): Promise<Arena> {
  const rows = await all<{ match_id: string; day: string }>((a, b) => db.from("arena_matches").select("match_id, day").order("id").range(a, b));
  // One row per signed-in fighter per match: a match is counted once, on the day it ended.
  const matches = [...new Map(rows.map((r) => [r.match_id, r])).values()];
  const day = (r: { day: string }) => dayOfIso(r.day);
  return {
    matches: { ...sumRecent(matches, today, day), all: matches.length },
    results: { ...sumRecent(rows, today, day), all: rows.length },
    daily: sumByDay(matches, days, day),
  };
}

async function loadGames(db: Db, today: string, days: string[]): Promise<Games> {
  const [runs, totals, arena] = await Promise.all([
    all<{ mission_slug: string; day: string }>((a, b) => db.from("mission_runs").select("mission_slug, day").gte("day", daysBefore(today, 29)).order("id").range(a, b)),
    Promise.all(MISSION_DEFS.map((m) => count(db.from("mission_runs").select("id", HEAD).eq("mission_slug", m.slug)))),
    section("Arena matches", () => loadArena(db, today, days)),
  ]);
  const day = (r: { day: string }) => dayOfIso(r.day);
  const missions = MISSION_DEFS.map((m, i) => ({
    slug: m.slug,
    title: m.title,
    offline: m.comingSoon === true,
    counts: { ...sumRecent(runs.filter((r) => r.mission_slug === m.slug), today, day), all: totals[i] },
  }));
  const known = runs.filter((r) => MISSION_DEFS.some((m) => m.slug === r.mission_slug));
  return {
    missions,
    missionsTotal: { ...sumRecent(known, today, day), all: totals.reduce((sum, n) => sum + n, 0) },
    dailyMissions: sumByDay(known, days, day),
    arena,
  };
}

/* ---------------------------- mints, properties -------------------------- */

interface MintRow {
  created_at: string;
  tier: string | null;
  wallet: string;
}

/** Every Astrochimp bought and delivered, oldest first. */
function loadMintRows(db: Db): Promise<MintRow[]> {
  return all<MintRow>((a, b) => db.from("nft_mint_claims").select("created_at, tier, wallet").neq("asset_address", "pending").order("created_at").order("id").range(a, b));
}

/** The database calls the Common tier "standard". */
const PAID_TIERS: [string, string][] = [
  ["standard", "Common"],
  ["rare", "Rare"],
];

async function loadBonusMints(db: Db, today: string): Promise<Period> {
  const { data, error } = await db.from("chimp_milestones").select("awarded_at, asset_address");
  if (error) throw new Error(error.message);
  // No address yet, or the word "minting": drawn, but the NFT has not been made.
  const made = ((data ?? []) as { awarded_at: string; asset_address: string | null }[]).filter((r) => r.asset_address && r.asset_address !== "minting");
  return { ...sumRecent(made, today, (r) => dayOfIso(r.awarded_at)), all: made.length };
}

function mintsFrom(rows: MintRow[], bonus: Period | null, today: string, days: string[]): Mints {
  const day = (r: MintRow) => dayOfIso(r.created_at);
  const of = (list: MintRow[]): Period => ({ ...sumRecent(list, today, day), all: list.length });
  const tiers = PAID_TIERS.map(([tier, label]) => ({ label, counts: of(rows.filter((r) => r.tier === tier)) }));
  const unmarked = rows.filter((r) => !PAID_TIERS.some(([tier]) => tier === r.tier));
  if (unmarked.length > 0) tiers.push({ label: "Tier not recorded", counts: of(unmarked) });
  return { total: of(rows), tiers, bonus, daily: sumByDay(rows, days, day) };
}

interface PropertySale {
  at: string;
  /** Whole $CHIMP the buyer paid: the property's list price. Nothing when Astro Corp's own wallet was the buyer. */
  chimp: number;
}

/** Every first sale of a property NFT, oldest first. */
async function loadPropertySales(db: Db): Promise<PropertySale[]> {
  const [claims, listed] = await Promise.all([
    all<{ created_at: string; wallet: string; property_id: string }>((a, b) =>
      db.from("property_mint_claims").select("created_at, wallet, property_id").neq("asset_address", "pending").order("created_at").order("id").range(a, b),
    ),
    all<{ id: string; price_chimp: number }>((a, b) => db.from("properties").select("id, price_chimp").order("id").range(a, b)),
  ]);
  const price = new Map(listed.map((p) => [p.id, p.price_chimp]));
  return claims.map((c) => ({ at: c.created_at, chimp: c.wallet === ASTRO_CORP_WALLET ? 0 : (price.get(c.property_id) ?? 0) }));
}

function propertiesFrom(sales: PropertySale[], today: string, days: string[]): Properties {
  const day = (s: PropertySale) => dayOfIso(s.at);
  const chimp = (s: PropertySale) => s.chimp;
  return {
    sold: { ...sumRecent(sales, today, day), all: sales.length },
    chimp: { ...sumRecent(sales, today, day, chimp), all: sales.reduce((sum, s) => sum + s.chimp, 0) },
    daily: sumByDay(sales, days, day),
  };
}

/* -------------------------- $CHIMP to Astro Corp ------------------------- */

type Source = "mints" | "properties" | "renames" | "mining" | "affiliates";

interface Payment {
  at: string;
  source: Source;
  /** $CHIMP base units. */
  base: bigint;
}

interface PaidSplit {
  paid_at: string;
  amount_base: string;
}

/** The affiliate commissions that really landed, each inside a buyer's own purchase. */
function loadPaidSplits(db: Db): Promise<PaidSplit[]> {
  return all<PaidSplit>((a, b) => db.from("affiliate_splits").select("paid_at, amount_base").not("paid_at", "is", null).order("paid_at").order("asset_address").range(a, b));
}

/** The smaller things players pay Astro Corp for: paid name changes, mining permits and mining tools. */
async function loadSmallPayments(db: Db): Promise<Payment[]> {
  const [renames, permits, tools] = await Promise.all([
    all<{ created_at: string }>((a, b) => db.from("handle_rename_claims").select("created_at").order("created_at").order("id").range(a, b)),
    all<{ created_at: string }>((a, b) => db.from("mining_permits").select("created_at").order("created_at").order("id").range(a, b)),
    all<{ created_at: string; chimp_paid_base: number | string }>((a, b) => db.from("tool_purchase_claims_v2").select("created_at, chimp_paid_base").order("created_at").order("id").range(a, b)),
  ]);
  return [
    ...renames.map((r): Payment => ({ at: r.created_at, source: "renames", base: RENAME_PRICE_BASE })),
    ...permits.map((p): Payment => ({ at: p.created_at, source: "mining", base: MINING_PERMIT_PRICE_BASE })),
    ...tools.map((t): Payment => ({ at: t.created_at, source: "mining", base: BigInt(t.chimp_paid_base) })),
  ];
}

/**
 * Every $CHIMP payment to Astro Corp the site has a record of, from its sale
 * records and the price each sale was made at. The site does not store the
 * amount with the sale (only a mining tool's), so this is worked out, not
 * read from the wallet.
 *
 * Checked on 2026-12-26 against the wallet's own history up to 2026-11-27:
 * every recorded mint and property sale matched its payment exactly. The
 * wallet had received about 2% more than this adds up to: payments from
 * September and October 2026 that have no sale record (test-era mints and
 * deeds, three property payments), and the 3% fees on property resales,
 * which the site keeps no history of.
 */
function paymentsFrom(mints: MintRow[], sales: PropertySale[], small: Payment[], splits: PaidSplit[]): Payment[] {
  return [
    // A purchase from Astro Corp's own wallet pays itself: nothing comes in.
    ...mints.filter((m) => m.wallet !== ASTRO_CORP_WALLET).map((m): Payment => ({ at: m.created_at, source: "mints", base: mintPriceBaseAt(m.created_at) })),
    ...sales.map((s): Payment => ({ at: s.at, source: "properties", base: BigInt(s.chimp) * CHIMP_UNIT })),
    ...small,
    // The buyer sent this part of the price straight to the affiliate, not to Astro Corp.
    ...splits.map((s): Payment => ({ at: s.paid_at, source: "affiliates", base: BigInt(s.amount_base) })),
  ];
}

function incomeFrom(payments: Payment[], now: number): Income {
  type Sums = Record<Source, bigint>;
  const none = (): Sums => ({ mints: 0n, properties: 0n, renames: 0n, mining: 0n, affiliates: 0n });
  const line = (key: string, s: Sums): IncomeLine => ({
    key,
    mints: toChimp(s.mints),
    properties: toChimp(s.properties),
    renames: toChimp(s.renames),
    mining: toChimp(s.mining),
    affiliates: toChimp(s.affiliates),
    total: toChimp(s.mints + s.properties + s.renames + s.mining - s.affiliates),
  });

  const byWeek = new Map<string, Sums>();
  const byMonth = new Map<string, Sums>();
  const ever = none();
  for (const p of payments) {
    const ms = Date.parse(p.at);
    if (!Number.isFinite(ms)) continue;
    const week = currentWeekStart(new Date(ms));
    const month = utcDayOf(ms).slice(0, 7);
    for (const [map, key] of [
      [byWeek, week],
      [byMonth, month],
    ] as const) {
      const sums = map.get(key) ?? none();
      sums[p.source] += p.base;
      map.set(key, sums);
    }
    ever[p.source] += p.base;
  }

  const weeks: IncomeLine[] = [];
  for (let i = 0, week = currentWeekStart(new Date(now)); i < WEEKS_SHOWN; i++, week = previousWeekStart(week)) {
    weeks.push(line(week, byWeek.get(week) ?? none()));
  }

  const months: IncomeLine[] = [];
  const first = [...byMonth.keys()].sort()[0];
  const at = new Date(now);
  for (let i = 0, y = at.getUTCFullYear(), m = at.getUTCMonth(); i < MONTHS_SHOWN; i++) {
    const key = `${y}-${String(m + 1).padStart(2, "0")}`;
    if (first === undefined ? i > 0 : key < first) break;
    months.push(line(key, byMonth.get(key) ?? none()));
    if (--m < 0) {
      m = 11;
      y--;
    }
  }
  return { weeks, months, all: line("all", ever) };
}

/* --------------------------------- leaders ------------------------------- */

/** What a score is measured in, per mission game. */
const SCORE_UNIT: Record<string, string> = {
  reaction: "ms",
  trivia: "of 5",
  "astro-run": "distance",
  "debris-field": "distance",
  mining: "m deep",
};

const shortWallet = (wallet: string) => `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

async function handlesOf(db: Db, wallets: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  // 100 a lookup: the list travels in the request's address, which has a size limit.
  for (let i = 0; i < wallets.length; i += 100) {
    const { data } = await db.from("players").select("wallet, handle").in("wallet", wallets.slice(i, i + 100));
    for (const p of data ?? []) names.set(p.wallet as string, p.handle as string);
  }
  return names;
}

/** The week's top players: overall by XP earned, each mission game by best score, the Arena by Glory earned. */
async function loadLeaders(db: Db, weekStart: string): Promise<WeekLeaders> {
  const from = `${weekStart}T00:00:00Z`;
  const nextWeek = utcDayOf(Date.parse(from) + 7 * DAY_MS);
  const lastDay = daysBefore(nextWeek, 1);

  const [xp, runs, fights] = await Promise.all([
    // The same view the players' own "this week" XP is read from (app/api/me).
    section("the week's XP", async () => {
      const { data, error } = await db
        .from("weekly_xp_live")
        .select("wallet, xp_earned")
        .eq("week_start", weekStart)
        .not("wallet", "like", GUEST)
        .gt("xp_earned", 0)
        .order("xp_earned", { ascending: false })
        .limit(TOP);
      if (error) throw new Error(error.message);
      return (data ?? []) as { wallet: string; xp_earned: number }[];
    }),
    section("the week's mission scores", () =>
      all<{ wallet: string; mission_slug: string; score: number }>((a, b) =>
        db.from("mission_runs").select("wallet, mission_slug, score").gte("created_at", from).lt("created_at", `${nextWeek}T00:00:00Z`).not("wallet", "like", GUEST).order("id").range(a, b),
      ),
    ),
    section("the week's Arena matches", () =>
      all<{ wallet: string; glory: number }>((a, b) => db.from("arena_matches").select("wallet, glory").gte("day", weekStart).lte("day", lastDay).not("wallet", "like", GUEST).order("id").range(a, b)),
    ),
  ]);

  // Wallets for now; the names are filled in below with one lookup.
  const boards: Board[] = [{ title: "Overall", unit: "XP earned", top: xp && xp.map((r) => ({ handle: r.wallet, value: r.xp_earned })) }];

  for (const m of MISSION_DEFS) {
    const mine = runs?.filter((r) => r.mission_slug === m.slug) ?? [];
    // A game that is offline only gets a board in a week somebody played it.
    if (m.comingSoon && mine.length === 0) continue;
    const lowerWins = MISSION_RULES[m.slug]?.higherIsBetter === false;
    const best = new Map<string, number>();
    for (const r of mine) {
      const had = best.get(r.wallet);
      if (had === undefined || (lowerWins ? r.score < had : r.score > had)) best.set(r.wallet, r.score);
    }
    const top = [...best].sort((x, y) => (lowerWins ? x[1] - y[1] : y[1] - x[1])).slice(0, TOP);
    boards.push({
      title: m.title,
      unit: `${SCORE_UNIT[m.slug] ?? "score"}${lowerWins ? ", lowest wins" : ""}`,
      top: runs && top.map(([wallet, value]) => ({ handle: wallet, value })),
    });
  }

  const glory = new Map<string, number>();
  for (const f of fights ?? []) glory.set(f.wallet, (glory.get(f.wallet) ?? 0) + f.glory);
  const fighters = [...glory].filter(([, g]) => g > 0).sort((x, y) => y[1] - x[1]).slice(0, TOP);
  boards.push({ title: "Astroworld Arena", unit: "Glory earned", top: fights && fighters.map(([wallet, value]) => ({ handle: wallet, value })) });

  const names = await handlesOf(db, [...new Set(boards.flatMap((b) => b.top?.map((l) => l.handle) ?? []))]);
  for (const b of boards) b.top = b.top && b.top.map((l) => ({ handle: names.get(l.handle) ?? shortWallet(l.handle), value: l.value }));
  return { weekStart, lastDay, boards };
}

/* ------------------------------ the rest --------------------------------- */

async function loadFeedback(): Promise<Feedback> {
  const [day, week, month, ever] = await Promise.all([feedbackLately(24), feedbackLately(7 * 24), feedbackLately(30 * 24), feedbackLately(EVER_HOURS)]);
  if (!day || !week || !month || !ever) throw new Error("beta_feedback could not be read");
  return {
    people: { today: day.people, week: week.people, month: month.people, all: ever.people },
    auto: { today: day.auto, week: week.auto, month: month.auto, all: ever.auto },
  };
}

async function loadGrowth(db: Db, today: string, splits: PaidSplit[] | null): Promise<Growth> {
  const [referred, emails] = await Promise.all([
    all<{ created_at: string }>((a, b) => db.from("referrals").select("created_at").order("created_at").order("referred_wallet").range(a, b)),
    count(db.from("launch_signups").select("id", HEAD).is("unsubscribed_at", null)),
  ]);
  return {
    referrals: { ...sumRecent(referred, today, (r) => dayOfIso(r.created_at)), all: referred.length },
    emailSignups: emails,
    commissions: splits && { count: splits.length, chimp: toChimp(splits.reduce((sum, s) => sum + BigInt(s.amount_base), 0n)) },
  };
}

/** Everything the page shows, read fresh. Never throws: a section that fails is null. */
export async function loadAnalytics(): Promise<Analytics> {
  const db = supabaseAdmin();
  const now = Date.now();
  const today = utcDayOf(now);
  const days = lastDays(today, DAYS_SHOWN);
  const thisWeek = currentWeekStart(new Date(now));

  // Read once, used twice: the mints and property sales are both counted and priced. Everything
  // is asked for at the same moment, so the page waits about as long as its slowest read.
  const mintRows = section("Astrochimp mints", () => loadMintRows(db));
  const bonusMints = section("bonus mints", () => loadBonusMints(db, today));
  const propertySales = section("property sales", () => loadPropertySales(db));
  const smallPayments = section("name changes and mining payments", () => loadSmallPayments(db));
  const paidSplits = section("affiliate commissions", () => loadPaidSplits(db));

  const [visitors, players, games, mints, properties, leaders, income, feedback, growth] = await Promise.all([
    section("visitors", () => loadVisitors(db, today, days)),
    section("players", () => loadPlayers(db, today, days)),
    section("games played", () => loadGames(db, today, days)),
    Promise.all([mintRows, bonusMints]).then(([rows, bonus]) => rows && mintsFrom(rows, bonus, today, days)),
    propertySales.then((sales) => sales && propertiesFrom(sales, today, days)),
    section("the weekly leaders", () => Promise.all([thisWeek, previousWeekStart(thisWeek)].map((week) => loadLeaders(db, week)))),
    section("$CHIMP paid to Astro Corp", async () => {
      const [rows, sales, small, splits] = await Promise.all([mintRows, propertySales, smallPayments, paidSplits]);
      // One missing piece would make the total wrong, so then there is no total.
      if (!rows || !sales || !small || !splits) throw new Error("a sale record could not be read");
      return incomeFrom(paymentsFrom(rows, sales, small, splits), now);
    }),
    section("beta feedback", loadFeedback),
    paidSplits.then((splits) => section("growth", () => loadGrowth(db, today, splits))),
  ]);

  return { today, days, visitors, players, games, mints, properties, leaders, income, feedback, growth };
}
