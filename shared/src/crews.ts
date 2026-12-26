/**
 * Crews in Astroworld, and the player pass that tells the game server who
 * somebody is.
 *
 * The rules are the founders' answers of 2026-12-10: a crew is forged at a set
 * level by buying an NFT Banner (whoever holds the Banner leads), it holds up
 * to 250 members, and a big, proven crew can become a Dynasty.
 *
 * The pass: the game server has no accounts of its own. The site, which knows
 * who is signed in, hands the player a short-lived signed note ("this is
 * wallet X, handle Y, level N, in crew Z") and the game server checks the
 * signature. The site signs with a private key; the game server only holds
 * the public half, so a leak there cannot be used to forge passes or site
 * logins. Without a pass a player still gets in, as an unnamed visitor with no
 * crew - exactly as before passes existed.
 */

export const CREW_RULES = {
  /** Player level needed to forge a crew. */
  forgeLevel: 8,
  /** Price of the Banner, in US dollars, paid in $CHIMP. */
  bannerPriceUsd: 97,
  maxMembers: 250,
  /** The founders' example bar for a crew to become a Dynasty. */
  dynastyMinMembers: 100,
} as const;

export function canForgeCrew(level: number): boolean {
  return Number.isFinite(level) && level >= CREW_RULES.forgeLevel;
}

/** The short code shown in front of a member's name: 2-4 capital letters or digits. */
export const CREW_TAG_MIN = 2;
export const CREW_TAG_MAX = 4;

export function cleanCrewTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const tag = raw.trim().toUpperCase();
  return new RegExp(`^[A-Z0-9]{${CREW_TAG_MIN},${CREW_TAG_MAX}}$`).test(tag) ? tag : null;
}

/** "#rrggbb" only: it goes straight into styles on other players' screens. */
export function cleanCrewColor(raw: unknown): string | null {
  return typeof raw === "string" && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : null;
}

function cleanSlug(raw: unknown): string | null {
  return typeof raw === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(raw) ? raw : null;
}

/* ------------------------------ the player pass ------------------------------ */

export const PLAYER_PASS_AUDIENCE = "astroworld:pass";
/** Long enough to cover a slow first load, short enough that a copied pass is soon useless. */
export const PLAYER_PASS_TTL_S = 300;

export interface PassCrew {
  slug: string;
  tag: string;
  color: string;
}

export interface PlayerPass {
  wallet: string;
  handle: string;
  level: number;
  /** A wallet-free guest account: plays, but has no crew and earns none of its score. */
  guest: boolean;
  crew: PassCrew | null;
}

/** What the site puts in the signed pass (JWT claims). */
export interface PlayerPassClaims {
  aud: string;
  sub: string;
  exp: number;
  handle: string;
  lvl: number;
  guest?: boolean;
  crew?: PassCrew;
}

export function passClaims(pass: PlayerPass, nowS: number): PlayerPassClaims {
  return {
    aud: PLAYER_PASS_AUDIENCE,
    sub: pass.wallet,
    exp: nowS + PLAYER_PASS_TTL_S,
    handle: pass.handle,
    lvl: pass.level,
    ...(pass.guest ? { guest: true } : {}),
    ...(pass.crew && !pass.guest ? { crew: pass.crew } : {}),
  };
}

/**
 * Turn the claims of a pass whose signature has ALREADY been checked into a
 * pass, or null if it is expired, meant for something else, or malformed.
 * A crew with a bad tag or colour is dropped; the player still gets in.
 */
export function readPassClaims(claims: unknown, nowS: number): PlayerPass | null {
  if (!claims || typeof claims !== "object") return null;
  const c = claims as Record<string, unknown>;
  if (c.aud !== PLAYER_PASS_AUDIENCE) return null;
  if (typeof c.exp !== "number" || c.exp <= nowS) return null;
  if (typeof c.sub !== "string" || c.sub.length === 0 || c.sub.length > 64) return null;
  if (typeof c.handle !== "string" || !/^[A-Za-z0-9_-]{3,20}$/.test(c.handle)) return null;
  const level = typeof c.lvl === "number" && Number.isFinite(c.lvl) ? Math.max(1, Math.floor(c.lvl)) : 1;
  const guest = c.guest === true;

  let crew: PassCrew | null = null;
  if (!guest && c.crew && typeof c.crew === "object") {
    const raw = c.crew as Record<string, unknown>;
    const slug = cleanSlug(raw.slug);
    const tag = cleanCrewTag(raw.tag);
    const color = cleanCrewColor(raw.color);
    if (slug && tag && color) crew = { slug, tag, color };
  }
  return { wallet: c.sub, handle: c.handle, level, guest, crew };
}

/* ------------------------------ the weekly crew race ------------------------------ */

/**
 * Every week the crews race, and the crew that wins flies its banners in the
 * Arena for the week after (founders' rules, 2026-12-10: every member's score
 * counts, and what the winners get is standing, never money).
 *
 * A week runs Monday 00:00 UTC to the next Monday, the same week the site's
 * weekly rewards use.
 *
 * What counts: XP from the site's missions, and Glory from Arena matches. The
 * founders' wording was "XP"; Glory did not exist then, and without it nothing
 * a player does in Astroworld would move their crew. Each can be switched off
 * here. Guests never count. Glory counts only up to a daily amount for each
 * member (CREW_GLORY_DAILY_CAP below).
 */
export const CREW_SCORE_COUNTS = { missionXp: true, arenaGlory: true } as const;

/**
 * At most this much of one member's Arena Glory counts toward their crew on
 * one UTC day. Their own Glory, rank and place on the Arena leaderboard are
 * not touched.
 *
 * Why: a match is worth 150 to 440 Glory, takes about three minutes and can be
 * played against the Arena's bots all day, while a strong day of missions is a
 * few hundred XP (the best on record is about 1,000). Uncapped, one member
 * with a free afternoon outscores a whole crew's week of missions, and the
 * race stops being about how many members turn up. 500 is about two good
 * matches, or a good day of missions.
 */
export const CREW_GLORY_DAILY_CAP = 500;

/**
 * What each member's Arena matches add to their crew: every UTC day's Glory up
 * to the cap, added up. `day` is the day a match ended on ("YYYY-MM-DD").
 */
export function crewGloryByMember(matches: readonly { wallet: string; day: string; glory: number }[], cap: number = CREW_GLORY_DAILY_CAP): Map<string, number> {
  const days = new Map<string, Map<string, number>>();
  for (const m of matches) {
    if (!(m.glory > 0)) continue;
    let mine = days.get(m.wallet);
    if (!mine) days.set(m.wallet, (mine = new Map()));
    mine.set(m.day, (mine.get(m.day) ?? 0) + m.glory);
  }
  const out = new Map<string, number>();
  for (const [wallet, mine] of days) {
    let sum = 0;
    for (const glory of mine.values()) sum += Math.min(cap, glory);
    out.set(wallet, sum);
  }
  return out;
}

const WEEK_MS = 7 * 86_400_000;

/** The Monday (UTC, "YYYY-MM-DD") that starts the week `at` falls in. */
export function crewWeekStart(at: number): string {
  const d = new Date(at);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const sinceMonday = (d.getUTCDay() + 6) % 7; // Monday 0 .. Sunday 6
  return new Date(day - sinceMonday * 86_400_000).toISOString().slice(0, 10);
}

/** The week before (negative `weeks`) or after the one starting on `weekStart`. */
export function shiftCrewWeek(weekStart: string, weeks: number): string {
  return new Date(Date.parse(`${weekStart}T00:00:00Z`) + weeks * WEEK_MS).toISOString().slice(0, 10);
}

/** The moment (ms) the week starting on `weekStart` is over. */
export function crewWeekEndsAt(weekStart: string): number {
  return Date.parse(`${weekStart}T00:00:00Z`) + WEEK_MS;
}

export interface CrewWeekScore {
  slug: string;
  /** Everything the crew's members scored that week. */
  score: number;
  /** Members who scored anything that week. */
  active: number;
}

/**
 * Highest score first. Level on score: the crew with more members who turned
 * up is ahead; still level: by name, only so the order never flickers.
 */
export function rankCrewWeek(rows: readonly CrewWeekScore[]): CrewWeekScore[] {
  return [...rows].sort((a, b) => b.score - a.score || b.active - a.active || a.slug.localeCompare(b.slug));
}

/** The week's winner, or null when no crew scored at all. */
export function crewWeekWinner(rows: readonly CrewWeekScore[]): CrewWeekScore | null {
  const top = rankCrewWeek(rows)[0];
  return top && top.score > 0 ? top : null;
}

/**
 * Add up a week: one line per player who scored (their crew, what they
 * scored), and every crew that should appear even with nothing.
 */
export function tallyCrewWeek(crews: readonly string[], players: readonly { crew: string; score: number }[]): CrewWeekScore[] {
  const by = new Map<string, CrewWeekScore>(crews.map((slug) => [slug, { slug, score: 0, active: 0 }]));
  for (const p of players) {
    const row = by.get(p.crew);
    if (!row || !(p.score > 0)) continue; // a crew that no longer exists, or a player who scored nothing
    row.score += Math.floor(p.score);
    row.active += 1;
  }
  return rankCrewWeek([...by.values()]);
}

/** A crew as the race shows it. */
export interface CrewWeekEntry extends CrewWeekScore {
  name: string;
  tag: string;
  color: string;
}

/** What GET /api/crews/week answers. */
export interface CrewWeekResponse {
  /** False: the scores could not be read just now; show nothing rather than zeros. */
  ready: boolean;
  weekStart: string;
  /** ISO time the current week closes. */
  endsAt: string;
  /** This week so far, leader first; every crew is listed. */
  standings: CrewWeekEntry[];
  /** Last week's winner, whose banners fly this week. Null: nobody scored last week. */
  reigning: CrewWeekEntry | null;
  /** The most Arena Glory one member can add to their crew in a day. Null: Glory does not count. */
  gloryDailyCap: number | null;
}
