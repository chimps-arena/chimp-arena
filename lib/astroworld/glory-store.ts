/**
 * Where Arena Glory is kept (table arena_matches, migration 0048). Server only.
 *
 * The rules are in shared/src/glory.ts; this file only reads and writes rows.
 * Every function returns null (or "unavailable") instead of throwing when the
 * table is not there yet, so a deployment without the migration still plays:
 * the game then keeps each player's career on their own device.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { addMatch, careerFrom, gloryDay, NO_TOTALS, type Career, type CareerTotals, type MatchLine, type MatchResult } from "@chimp-arena/shared";

/** Is this site set up to take match reports from the game server? */
export function reportSecret(): string | null {
  return process.env.ASTROWORLD_REPORT_SECRET?.trim() || null;
}

interface MatchRow {
  ended_at: string;
  place: number;
  fighters: number;
  kills: number;
  deaths: number;
  best_streak: number;
  headshots: number;
}
const MATCH_COLUMNS = "ended_at, place, fighters, kills, deaths, best_streak, headshots";

const toResult = (row: MatchRow): MatchResult => ({
  at: Date.parse(row.ended_at),
  place: row.place,
  fighters: row.fighters,
  kills: row.kills,
  deaths: row.deaths,
  bestStreak: row.best_streak,
  headshots: row.headshots,
});

/** The matches a player finished on one UTC day, oldest first. Null: the table is not there. */
async function matchesOn(db: SupabaseClient, wallet: string, day: string): Promise<MatchResult[] | null> {
  const { data, error } = await db.from("arena_matches").select(MATCH_COLUMNS).eq("wallet", wallet).eq("day", day).order("ended_at", { ascending: true }).limit(500);
  if (error) return null;
  return ((data ?? []) as MatchRow[]).map(toResult);
}

/** A player's career as of `now`. Null: Glory is not being kept on this deployment. */
export async function loadCareer(db: SupabaseClient, wallet: string, now: number): Promise<Career | null> {
  const day = gloryDay(now);
  const [today, totals] = await Promise.all([
    matchesOn(db, wallet, day),
    db.from("arena_standings").select("glory, matches, wins, kills, deaths, best_streak, best_kills").eq("wallet", wallet).maybeSingle(),
  ]);
  if (today === null || totals.error) return null;
  const t = totals.data;
  const sums: CareerTotals = t
    ? { glory: t.glory ?? 0, matches: t.matches ?? 0, wins: t.wins ?? 0, kills: t.kills ?? 0, deaths: t.deaths ?? 0, bestStreak: t.best_streak ?? 0, bestKills: t.best_kills ?? 0 }
    : NO_TOTALS;
  return careerFrom(sums, day, today);
}

export type Recorded = "saved" | "duplicate" | "unavailable";

/**
 * Store one player's finished match with the Glory it earned. The same match
 * reported twice is stored once.
 */
export async function recordMatch(db: SupabaseClient, wallet: string, matchId: string, at: number, fighters: number, line: MatchLine): Promise<Recorded> {
  const day = gloryDay(at);
  const today = await matchesOn(db, wallet, day);
  if (today === null) return "unavailable";
  const result: MatchResult = { at, fighters, ...line };
  // Only the day's earlier matches matter for what this one earns (the daily challenges).
  const reward = addMatch(careerFrom(NO_TOTALS, day, today), result);
  const { error } = await db.from("arena_matches").insert({
    match_id: matchId,
    wallet,
    ended_at: new Date(at).toISOString(),
    day,
    place: line.place,
    fighters,
    kills: line.kills,
    deaths: line.deaths,
    best_streak: line.bestStreak,
    headshots: line.headshots,
    glory: reward.earned,
    challenges: reward.completed.map((c) => c.id),
  });
  if (!error) return "saved";
  // 23505: this player's row for this match is already there.
  return error.code === "23505" ? "duplicate" : "unavailable";
}

export interface ArenaLeader {
  rank: number;
  handle: string;
  crewSlug: string | null;
  glory: number;
  matches: number;
  wins: number;
  kills: number;
}

/** Guest accounts cost nothing to make, so only wallet players rank (the same rule as the XP leaderboard). */
const GUEST_PATTERN = "guest_%";

/** The top of the Arena leaderboard. Null: Glory is not being kept on this deployment. */
export async function topFighters(db: SupabaseClient, limit: number): Promise<ArenaLeader[] | null> {
  const { data, error } = await db
    .from("arena_standings")
    .select("wallet, glory, matches, wins, kills")
    .not("wallet", "like", GUEST_PATTERN)
    .gt("glory", 0)
    .order("glory", { ascending: false })
    .order("last_match_at", { ascending: true })
    .limit(limit);
  if (error) return null;
  const rows = data ?? [];
  if (rows.length === 0) return [];
  const { data: people } = await db
    .from("players")
    .select("wallet, handle, crew_slug")
    .in(
      "wallet",
      rows.map((r) => r.wallet),
    );
  const who = new Map((people ?? []).map((p) => [p.wallet as string, p]));
  return rows.map((r, i) => ({
    rank: i + 1,
    handle: (who.get(r.wallet)?.handle as string | undefined) ?? "Unknown",
    crewSlug: (who.get(r.wallet)?.crew_slug as string | null | undefined) ?? null,
    glory: r.glory ?? 0,
    matches: r.matches ?? 0,
    wins: r.wins ?? 0,
    kills: r.kills ?? 0,
  }));
}
