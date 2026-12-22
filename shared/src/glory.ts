/**
 * Glory: what a fighter earns in the Arena. The Arena's own points, named
 * after its motto (blood, skill, glory).
 *
 * Kept apart from the site's XP on purpose: XP feeds Gold and the weekly
 * rewards, and Arena matches can be played against bots all day. Glory buys
 * nothing and pays nothing. It is a rank to climb and a number to compare.
 *
 * Rules only (no storage), so the game client and, later, the game server
 * award exactly the same.
 */

/** One finished match, from one fighter's side. */
export interface MatchResult {
  /** When it ended, ms. */
  at: number;
  /** 1 = winner. */
  place: number;
  fighters: number;
  kills: number;
  deaths: number;
  /** Most kills in a row without dying. */
  bestStreak: number;
  headshots: number;
}

export const GLORY = {
  perKill: 10,
  perHeadshot: 5,
  /** For seeing a match through to the end, with at least one kill (standing idle in the ring earns nothing). */
  finish: 20,
  /** First, second and third place (in a ring of four or more). */
  place: [60, 30, 15],
  /** Best streak of 3+, and of 5+ (only the higher one counts). */
  streak3: 15,
  streak5: 35,
} as const;

export interface GloryLine {
  label: string;
  glory: number;
}

/** What a match is worth, line by line. */
export function matchGlory(r: MatchResult): { total: number; lines: GloryLine[] } {
  const lines: GloryLine[] = [];
  const kills = Math.max(0, Math.floor(r.kills));
  const heads = Math.max(0, Math.min(kills, Math.floor(r.headshots)));
  if (kills > 0) lines.push({ label: `${kills} kill${kills === 1 ? "" : "s"}`, glory: kills * GLORY.perKill });
  if (heads > 0) lines.push({ label: `${heads} headshot${heads === 1 ? "" : "s"}`, glory: heads * GLORY.perHeadshot });
  if (r.bestStreak >= 5) lines.push({ label: `${r.bestStreak} in a row`, glory: GLORY.streak5 });
  else if (r.bestStreak >= 3) lines.push({ label: `${r.bestStreak} in a row`, glory: GLORY.streak3 });
  const placeBonus = r.fighters >= 4 && kills > 0 ? (GLORY.place[r.place - 1] ?? 0) : 0;
  if (placeBonus > 0) lines.push({ label: r.place === 1 ? "Won the match" : r.place === 2 ? "Second place" : "Third place", glory: placeBonus });
  if (kills > 0) lines.push({ label: "Finished the match", glory: GLORY.finish });
  return { total: lines.reduce((sum, l) => sum + l.glory, 0), lines };
}

/* ---------------------------------- ranks ---------------------------------- */

/**
 * A good match is worth 200 to 400 Glory. The first rank comes in a match or
 * two so a new fighter sees the ladder move; the top one takes days of play.
 */
export const ARENA_RANKS = [
  { name: "Rookie", at: 0 },
  { name: "Contender", at: 250 },
  { name: "Brawler", at: 750 },
  { name: "Gladiator", at: 2000 },
  { name: "Champion", at: 5000 },
  { name: "Warlord", at: 12000 },
  { name: "Legend", at: 30000 },
] as const;

export interface RankProgress {
  /** 0-based position in ARENA_RANKS. */
  index: number;
  name: string;
  /** The next rank's name, or null at the top. */
  next: string | null;
  /** Glory earned inside this rank, and how much the rank spans. */
  into: number;
  span: number;
  pct: number;
}

export function arenaRank(glory: number): RankProgress {
  const g = Math.max(0, glory);
  let index = 0;
  for (let i = 0; i < ARENA_RANKS.length; i++) if (g >= ARENA_RANKS[i].at) index = i;
  const here = ARENA_RANKS[index];
  const next = ARENA_RANKS[index + 1];
  if (!next) return { index, name: here.name, next: null, into: g - here.at, span: 0, pct: 100 };
  const span = next.at - here.at;
  return { index, name: here.name, next: next.name, into: g - here.at, span, pct: Math.min(100, ((g - here.at) / span) * 100) };
}

/* ----------------------------- daily challenges ----------------------------- */

export interface Challenge {
  id: string;
  title: string;
  goal: number;
  glory: number;
  /** How far one match moves it: added up over the day ("sum") or the best single match ("best"). */
  mode: "sum" | "best";
  amount: (r: MatchResult) => number;
}

const CHALLENGES: Challenge[] = [
  { id: "play3", title: "Fight 3 matches (a kill in each)", goal: 3, glory: 60, mode: "sum", amount: (r) => (r.kills > 0 ? 1 : 0) },
  { id: "kills25", title: "Get 25 kills", goal: 25, glory: 80, mode: "sum", amount: (r) => r.kills },
  { id: "win1", title: "Win a match", goal: 1, glory: 80, mode: "sum", amount: (r) => (r.place === 1 && r.kills > 0 ? 1 : 0) },
  { id: "top3x2", title: "Finish in the top three twice", goal: 2, glory: 60, mode: "sum", amount: (r) => (r.place <= 3 && r.kills > 0 ? 1 : 0) },
  { id: "heads5", title: "Land 5 headshot kills", goal: 5, glory: 70, mode: "sum", amount: (r) => r.headshots },
  { id: "streak4", title: "Get 4 kills in a row", goal: 4, glory: 70, mode: "best", amount: (r) => r.bestStreak },
  { id: "kills12", title: "Get 12 kills in one match", goal: 12, glory: 80, mode: "best", amount: (r) => r.kills },
  { id: "deaths3", title: "Finish a match with 3 deaths or fewer", goal: 1, glory: 70, mode: "sum", amount: (r) => (r.deaths <= 3 && r.kills >= 5 ? 1 : 0) },
];

export const CHALLENGES_PER_DAY = 3;

/** The UTC day a moment falls on: "2026-12-25". Challenges change at midnight UTC, like the site's missions. */
export function gloryDay(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

/** The day's challenges: the same three for everyone, a different three each day. */
export function dailyChallenges(day: string): Challenge[] {
  // Days since 1970, so the choice walks through the list instead of jumping about.
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const start = ((Number.isFinite(n) ? n : 0) * CHALLENGES_PER_DAY) % CHALLENGES.length;
  return Array.from({ length: CHALLENGES_PER_DAY }, (_, i) => CHALLENGES[(start + i) % CHALLENGES.length]);
}

/** A challenge's progress after one more match. */
export function challengeProgress(c: Challenge, before: number, r: MatchResult): number {
  const amount = Math.max(0, c.amount(r));
  return Math.min(c.goal, c.mode === "sum" ? before + amount : Math.max(before, amount));
}

/* --------------------------------- a career --------------------------------- */

/** Everything kept about one fighter's time in the Arena. */
export interface Career {
  glory: number;
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  bestStreak: number;
  bestKills: number;
  /** The day the challenge progress below belongs to. */
  day: string;
  /** Progress by challenge id, and which have paid out, for `day`. */
  progress: Record<string, number>;
  paid: string[];
}

export const NEW_CAREER: Career = { glory: 0, matches: 0, wins: 0, kills: 0, deaths: 0, bestStreak: 0, bestKills: 0, day: "", progress: {}, paid: [] };

export interface MatchReward {
  career: Career;
  /** Glory from the match itself. */
  lines: GloryLine[];
  /** Challenges this match completed. */
  completed: Challenge[];
  /** Everything earned: the match plus completed challenges. */
  earned: number;
  rankBefore: RankProgress;
  rankAfter: RankProgress;
}

/** Add a finished match to a career. Pure: returns the new career and what was earned. */
export function addMatch(career: Career, r: MatchResult): MatchReward {
  const day = gloryDay(r.at);
  const sameDay = career.day === day;
  const progress: Record<string, number> = sameDay ? { ...career.progress } : {};
  const paid = sameDay ? [...career.paid] : [];
  const { total, lines } = matchGlory(r);
  const completed: Challenge[] = [];
  for (const c of dailyChallenges(day)) {
    progress[c.id] = challengeProgress(c, progress[c.id] ?? 0, r);
    if (progress[c.id] >= c.goal && !paid.includes(c.id)) {
      paid.push(c.id);
      completed.push(c);
    }
  }
  const earned = total + completed.reduce((sum, c) => sum + c.glory, 0);
  const won = r.place === 1 && r.kills > 0;
  const next: Career = {
    glory: career.glory + earned,
    matches: career.matches + 1,
    wins: career.wins + (won ? 1 : 0),
    kills: career.kills + Math.max(0, r.kills),
    deaths: career.deaths + Math.max(0, r.deaths),
    bestStreak: Math.max(career.bestStreak, r.bestStreak),
    bestKills: Math.max(career.bestKills, r.kills),
    day,
    progress,
    paid,
  };
  return { career: next, lines, completed, earned, rankBefore: arenaRank(career.glory), rankAfter: arenaRank(next.glory) };
}

/** The lifetime numbers of a career: everything but the day's challenge progress. */
export type CareerTotals = Pick<Career, "glory" | "matches" | "wins" | "kills" | "deaths" | "bestStreak" | "bestKills">;

export const NO_TOTALS: CareerTotals = { glory: 0, matches: 0, wins: 0, kills: 0, deaths: 0, bestStreak: 0, bestKills: 0 };

/**
 * A career rebuilt from what is stored: the lifetime totals, plus the matches
 * already played on `day` (oldest first), which give the day's challenge
 * progress. Matches from any other day are ignored.
 */
export function careerFrom(totals: CareerTotals, day: string, playedThatDay: readonly MatchResult[]): Career {
  let c: Career = { ...NEW_CAREER, day };
  for (const r of playedThatDay) if (gloryDay(r.at) === day) c = addMatch(c, r).career;
  return { ...totals, day, progress: c.progress, paid: c.paid };
}

/** Today's challenges with how far along a career is in each. */
export function challengeBoard(career: Career, now: number): { challenge: Challenge; progress: number; done: boolean }[] {
  const day = gloryDay(now);
  const sameDay = career.day === day;
  return dailyChallenges(day).map((challenge) => {
    const progress = sameDay ? Math.min(challenge.goal, career.progress[challenge.id] ?? 0) : 0;
    return { challenge, progress, done: progress >= challenge.goal };
  });
}

/* ------------------------- telling people about it ------------------------- */

/** One fighter's line in a finished match. */
export interface MatchLine {
  place: number;
  kills: number;
  deaths: number;
  bestStreak: number;
  headshots: number;
}

/** Game server -> each person in the room, when a match ends ("matchEnd"). */
export interface ArenaMatchEnd {
  matchId: string;
  /** When it ended, ms. */
  at: number;
  fighters: number;
  /** By session id. Bots included. */
  lines: Record<string, MatchLine>;
  /** True when this person's result was sent to the site for their account. */
  saved: boolean;
}

/** Game server -> site: the people with an account who finished a match. */
export interface ArenaMatchReport {
  matchId: string;
  at: number;
  fighters: number;
  results: ({ wallet: string } & MatchLine)[];
}

/** The header the game server signs a report with: "t=<ms>,v1=<hex hmac-sha256 of `${t}.${body}`>". */
export const REPORT_SIGNATURE_HEADER = "x-astroworld-signature";
/** A signed report is good for this long (its match id stops a replay inside that time). */
export const REPORT_MAX_AGE_MS = 5 * 60_000;
export const reportSigningText = (t: number, body: string) => `${t}.${body}`;

const whole = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

/**
 * Read a report that has ALREADY had its signature checked. Null if anything
 * in it is out of shape or could not have happened in a match. A match that
 * ended with fewer than `minFighters` was cut short and counts for nothing.
 */
export function readMatchReport(raw: unknown, limits: { minFighters: number; maxFighters: number; maxKills: number }): ArenaMatchReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.matchId !== "string" || !/^[A-Za-z0-9_.:-]{6,80}$/.test(r.matchId)) return null;
  const at = whole(r.at, 1_600_000_000_000, 9_999_999_999_999);
  const fighters = whole(r.fighters, limits.minFighters, limits.maxFighters);
  if (at === null || fighters === null || !Array.isArray(r.results) || r.results.length > limits.maxFighters) return null;
  const results: ArenaMatchReport["results"] = [];
  const seen = new Set<string>();
  for (const item of r.results) {
    if (!item || typeof item !== "object") return null;
    const x = item as Record<string, unknown>;
    if (typeof x.wallet !== "string" || x.wallet.length === 0 || x.wallet.length > 64 || seen.has(x.wallet)) return null;
    seen.add(x.wallet);
    const place = whole(x.place, 1, fighters);
    const kills = whole(x.kills, 0, limits.maxKills);
    const deaths = whole(x.deaths, 0, 500);
    const bestStreak = whole(x.bestStreak, 0, limits.maxKills);
    const headshots = whole(x.headshots, 0, limits.maxKills);
    if (place === null || kills === null || deaths === null || bestStreak === null || headshots === null) return null;
    if (bestStreak > kills || headshots > kills) return null;
    results.push({ wallet: x.wallet, place, kills, deaths, bestStreak, headshots });
  }
  return { matchId: r.matchId, at, fighters, results };
}
