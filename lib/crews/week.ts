/**
 * Reads the weekly crew race from the database. Server only.
 *
 * The rules (what counts, who wins) are in shared/src/crews.ts; this file
 * only fetches each player's score for a week and hands it over.
 *
 * It asks for the players who scored that week and nobody else, in pages, so
 * the work grows with how many people played, not with how many ever signed
 * up. If the game gets big enough for that to be slow, move the adding-up
 * into one SQL function; nothing outside this file would change.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CREW_GLORY_DAILY_CAP,
  CREW_SCORE_COUNTS,
  crewGloryByMember,
  crewWeekEndsAt,
  crewWeekStart,
  crewWeekWinner,
  shiftCrewWeek,
  tallyCrewWeek,
  type CrewWeekEntry,
  type CrewWeekResponse,
  type CrewWeekScore,
} from "@chimp-arena/shared";
import { CREWS } from "@/lib/game/config";

/** PostgREST hands back at most this many rows a request. */
const PAGE = 1000;
/** Wallets per "which crew are these in?" request (they travel in the address). */
const LOOKUP = 100;
/** A stop for the paging loops: far more than a week can hold today. */
const MAX_PAGES = 200;

class ReadError extends Error {}

/** Every row of a query, page by page. `page` gets the first and last row number to fetch. */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE, (i + 1) * PAGE - 1);
    if (error) throw new ReadError(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
  throw new ReadError("too many rows for one week");
}

/** wallet -> what that player scored in the week starting on `weekStart`. Guests are left out. */
async function playerScores(db: SupabaseClient, weekStart: string): Promise<Map<string, number>> {
  const scores = new Map<string, number>();
  const add = (wallet: string, n: number) => {
    if (n > 0) scores.set(wallet, (scores.get(wallet) ?? 0) + n);
  };

  if (CREW_SCORE_COUNTS.missionXp) {
    const rows = await allRows<{ wallet: string; xp_earned: number }>((from, to) =>
      db.from("weekly_xp_live").select("wallet, xp_earned").eq("week_start", weekStart).not("wallet", "like", "guest_%").order("wallet").range(from, to),
    );
    for (const r of rows) add(r.wallet, r.xp_earned);
  }

  if (CREW_SCORE_COUNTS.arenaGlory) {
    // `day` is the UTC day the match ended on, so a week is seven of them. A member's Glory
    // counts up to a daily amount (see CREW_GLORY_DAILY_CAP for why).
    const rows = await allRows<{ wallet: string; day: string; glory: number }>((from, to) =>
      db.from("arena_matches").select("wallet, day, glory").gte("day", weekStart).lt("day", shiftCrewWeek(weekStart, 1)).not("wallet", "like", "guest_%").order("id").range(from, to),
    );
    for (const [wallet, glory] of crewGloryByMember(rows)) add(wallet, glory);
  }
  return scores;
}

/** One week's race: every crew, leader first. */
async function crewWeek(db: SupabaseClient, weekStart: string): Promise<CrewWeekScore[]> {
  const scores = await playerScores(db, weekStart);
  const wallets = [...scores.keys()];
  const players: { crew: string; score: number }[] = [];
  for (let i = 0; i < wallets.length; i += LOOKUP) {
    const { data, error } = await db.from("players").select("wallet, crew_slug").in("wallet", wallets.slice(i, i + LOOKUP)).not("crew_slug", "is", null);
    if (error) throw new ReadError(error.message);
    for (const p of data ?? []) players.push({ crew: p.crew_slug as string, score: scores.get(p.wallet as string) ?? 0 });
  }
  return tallyCrewWeek(
    CREWS.map((c) => c.slug),
    players,
  );
}

function entry(row: CrewWeekScore): CrewWeekEntry | null {
  const crew = CREWS.find((c) => c.slug === row.slug);
  return crew ? { ...row, name: crew.name, tag: crew.tag, color: crew.color } : null;
}

/**
 * This week's standings and last week's winner. Never throws: if the scores
 * cannot be read it answers `ready: false`, and pages show nothing instead of
 * a race where everybody has zero.
 */
export async function readCrewWeek(db: SupabaseClient, now = Date.now()): Promise<CrewWeekResponse> {
  const weekStart = crewWeekStart(now);
  const endsAt = new Date(crewWeekEndsAt(weekStart)).toISOString();
  const gloryDailyCap = CREW_SCORE_COUNTS.arenaGlory ? CREW_GLORY_DAILY_CAP : null;
  try {
    const [thisWeek, lastWeek] = await Promise.all([crewWeek(db, weekStart), crewWeek(db, shiftCrewWeek(weekStart, -1))]);
    const winner = crewWeekWinner(lastWeek);
    return {
      ready: true,
      weekStart,
      endsAt,
      standings: thisWeek.map(entry).filter((e): e is CrewWeekEntry => e !== null),
      reigning: winner ? entry(winner) : null,
      gloryDailyCap,
    };
  } catch (err) {
    console.error("crew race: the week's scores could not be read", err instanceof ReadError ? err.message : err);
    return { ready: false, weekStart, endsAt, standings: [], reigning: null, gloryDailyCap };
  }
}
