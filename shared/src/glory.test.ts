import { describe, expect, it } from "vitest";
import {
  addMatch,
  ARENA_RANKS,
  arenaRank,
  careerFrom,
  challengeBoard,
  CHALLENGES_PER_DAY,
  dailyChallenges,
  GLORY,
  gloryDay,
  matchGlory,
  NEW_CAREER,
  NO_TOTALS,
  readMatchReport,
  type MatchResult,
} from "./glory";

const DAY = Date.UTC(2026, 11, 25, 12);
const match = (over: Partial<MatchResult> = {}): MatchResult => ({ at: DAY, place: 4, fighters: 6, kills: 0, deaths: 0, bestStreak: 0, headshots: 0, ...over });

describe("glory for a match", () => {
  it("pays for kills, headshots, the best streak, the place and for finishing", () => {
    const { total, lines } = matchGlory(match({ place: 1, kills: 20, headshots: 4, bestStreak: 6 }));
    expect(total).toBe(20 * GLORY.perKill + 4 * GLORY.perHeadshot + GLORY.streak5 + GLORY.place[0] + GLORY.finish);
    expect(lines.map((l) => l.label)).toEqual(["20 kills", "4 headshots", "6 in a row", "Won the match", "Finished the match"]);
  });

  it("pays nothing to a fighter who scored nothing, even in first place", () => {
    // Everyone on zero: "first" by name order is not a win, and standing idle earns no Glory.
    expect(matchGlory(match({ place: 1 }))).toEqual({ total: 0, lines: [] });
    expect(matchGlory(match({ kills: 1 })).total).toBe(GLORY.perKill + GLORY.finish);
  });

  it("gives no place bonus in a ring of fewer than four", () => {
    const duel = matchGlory(match({ place: 1, fighters: 2, kills: 20 }));
    expect(duel.total).toBe(20 * GLORY.perKill + GLORY.finish);
  });

  it("never counts more headshots than kills, or negative numbers", () => {
    expect(matchGlory(match({ kills: 2, headshots: 9 })).total).toBe(2 * GLORY.perKill + 2 * GLORY.perHeadshot + GLORY.finish);
    expect(matchGlory(match({ kills: -5, headshots: -2 })).total).toBe(0);
  });
});

describe("arena ranks", () => {
  it("start at Rookie and climb at each threshold", () => {
    expect(arenaRank(0).name).toBe("Rookie");
    for (const r of ARENA_RANKS) expect(arenaRank(r.at).name).toBe(r.name);
    expect(arenaRank(ARENA_RANKS[1].at - 1).name).toBe("Rookie");
  });

  it("report progress to the next rank, and a full bar at the top", () => {
    const half = arenaRank(125);
    expect(half).toMatchObject({ name: "Rookie", next: "Contender", into: 125, span: 250, pct: 50 });
    const top = arenaRank(999_999);
    expect(top).toMatchObject({ name: "Legend", next: null, pct: 100 });
  });
});

describe("daily challenges", () => {
  it("are three different ones, the same all day, and not the same three the next day", () => {
    const today = dailyChallenges("2026-12-25");
    expect(today).toHaveLength(CHALLENGES_PER_DAY);
    expect(new Set(today.map((c) => c.id)).size).toBe(CHALLENGES_PER_DAY);
    expect(dailyChallenges(gloryDay(DAY)).map((c) => c.id)).toEqual(today.map((c) => c.id));
    expect(dailyChallenges("2026-12-26").map((c) => c.id)).not.toEqual(today.map((c) => c.id));
  });

  it("survive a bad date", () => {
    expect(dailyChallenges("not a day")).toHaveLength(CHALLENGES_PER_DAY);
  });
});

describe("a career", () => {
  it("adds up matches, and a completed challenge pays once", () => {
    const day = gloryDay(DAY);
    const [first] = dailyChallenges(day);
    // A match big enough to finish any single challenge on its own or within three matches.
    const big = match({ place: 1, kills: 25, headshots: 6, bestStreak: 8, deaths: 1 });
    let career = NEW_CAREER;
    let paidFor = 0;
    for (let i = 0; i < 4; i++) {
      const reward = addMatch(career, big);
      paidFor += reward.completed.filter((c) => c.id === first.id).length;
      expect(reward.earned).toBe(matchGlory(big).total + reward.completed.reduce((sum, c) => sum + c.glory, 0));
      career = reward.career;
    }
    expect(paidFor).toBe(1);
    expect(career.matches).toBe(4);
    expect(career.wins).toBe(4);
    expect(career.kills).toBe(100);
    expect(career.bestStreak).toBe(8);
    expect(career.bestKills).toBe(25);
    expect(career.paid).toHaveLength(CHALLENGES_PER_DAY);
  });

  it("starts the challenges again on a new day and keeps the totals", () => {
    const one = addMatch(NEW_CAREER, match({ place: 1, kills: 25, headshots: 6, bestStreak: 8 })).career;
    const nextDay = addMatch(one, match({ at: DAY + 86_400_000, kills: 1 }));
    expect(nextDay.career.day).toBe(gloryDay(DAY + 86_400_000));
    expect(nextDay.career.paid.length).toBeLessThan(CHALLENGES_PER_DAY);
    expect(nextDay.career.glory).toBeGreaterThan(one.glory);
    expect(nextDay.career.matches).toBe(2);
  });

  it("reports a rank change", () => {
    const reward = addMatch({ ...NEW_CAREER, glory: 240 }, match({ kills: 3 }));
    expect(reward.rankBefore.name).toBe("Rookie");
    expect(reward.rankAfter.name).toBe("Contender");
  });

  it("does not change the career it was given", () => {
    const before = JSON.stringify(NEW_CAREER);
    addMatch(NEW_CAREER, match({ kills: 5 }));
    expect(JSON.stringify(NEW_CAREER)).toBe(before);
  });
});

describe("a career rebuilt from what is stored", () => {
  const day = gloryDay(DAY);
  const big = match({ place: 1, kills: 25, headshots: 6, bestStreak: 8, deaths: 1 });

  it("has the same challenge progress as the career that played those matches", () => {
    let played = NEW_CAREER;
    const history: MatchResult[] = [];
    for (let i = 0; i < 3; i++) {
      history.push({ ...big, at: DAY + i * 1000 });
      played = addMatch(played, history[i]).career;
    }
    const { day: _d, progress: _p, paid: _paid, ...totals } = played;
    expect(careerFrom(totals, day, history)).toEqual(played);
  });

  it("pays a challenge once however the day's matches are stored and read back", () => {
    // The site works out each match's Glory from the rows it already has for that day.
    const history: MatchResult[] = [];
    let total = 0;
    const paid: string[] = [];
    for (let i = 0; i < 5; i++) {
      const next = { ...big, at: DAY + i * 1000 };
      const reward = addMatch(careerFrom(NO_TOTALS, day, history), next);
      total += reward.earned;
      paid.push(...reward.completed.map((c) => c.id));
      history.push(next);
    }
    expect(new Set(paid).size).toBe(paid.length);
    expect(paid).toHaveLength(CHALLENGES_PER_DAY);
    expect(total).toBe(5 * matchGlory(big).total + dailyChallenges(day).reduce((sum, c) => sum + c.glory, 0));
  });

  it("ignores another day's matches, and shows an empty board on a new day", () => {
    const yesterday = { ...big, at: DAY - 86_400_000 };
    expect(careerFrom(NO_TOTALS, day, [yesterday]).paid).toEqual([]);
    const done = addMatch(addMatch(addMatch(NEW_CAREER, big).career, big).career, big).career;
    expect(challengeBoard(done, DAY).every((row) => row.done)).toBe(true);
    const tomorrow = challengeBoard(done, DAY + 86_400_000);
    expect(tomorrow).toHaveLength(CHALLENGES_PER_DAY);
    expect(tomorrow.every((row) => row.progress === 0 && !row.done)).toBe(true);
  });
});

describe("a match report from the game server", () => {
  const limits = { minFighters: 2, maxFighters: 8, maxKills: 30 };
  const good = { matchId: "room1.abc123", at: DAY, fighters: 6, results: [{ wallet: "W1", place: 1, kills: 20, deaths: 3, bestStreak: 6, headshots: 4 }] };

  it("is read when everything in it could have happened", () => {
    expect(readMatchReport(good, limits)).toEqual(good);
    expect(readMatchReport({ ...good, results: [] }, limits)).toEqual({ ...good, results: [] });
  });

  it("is refused when it could not have", () => {
    const line = good.results[0];
    const bad: unknown[] = [
      null,
      "text",
      { ...good, matchId: "no spaces allowed" },
      { ...good, at: 12 },
      { ...good, fighters: 9 },
      // Everyone else left: a match with one fighter was never played out.
      { ...good, fighters: 1 },
      { ...good, results: "none" },
      { ...good, results: [{ ...line, place: 7 }] },
      { ...good, results: [{ ...line, kills: 31 }] },
      { ...good, results: [{ ...line, kills: 2.5 }] },
      { ...good, results: [{ ...line, headshots: 21 }] },
      { ...good, results: [{ ...line, bestStreak: 21 }] },
      { ...good, results: [{ ...line, wallet: "" }] },
      { ...good, results: [line, line] },
      { ...good, results: Array.from({ length: 9 }, (_, i) => ({ ...line, wallet: `W${i}` })) },
    ];
    for (const b of bad) expect(readMatchReport(b, limits)).toBeNull();
  });
});
